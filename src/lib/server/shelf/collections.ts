import { linkedModes, type LinkedMode, type PageInfo, type PageOption } from '../../api';
import { buildEpub } from './epub';
import { fetchBytes, fetchText } from './http';
import { materializeLinks, normalizeUrl } from './links';
import type { Book } from './model';
import { pageChapter, parseCapturedPages } from './pages';
import {
	churchLinks,
	fetchChurchBook,
	issueCoverUrl,
	latestIssueUri,
	magazines,
	parseStudyUrl,
	scriptureLinks,
	type Magazine
} from './sources/church';
import { cleanSeriesPost, fairLinks, fetchBlogPost, fetchSeriesIndex } from './sources/fair';
import { fetchInterpreterArticle, interpreterLinks } from './sources/interpreter';
import { detectSeries, pageLinks } from './series';
import { loadFragment } from './xhtml';

/** `open` collections may be shown to anyone; the rest only to allowlisted users until the publisher grants permission. */
export type Permission = 'open' | 'pending' | 'private';

export type CollectionParam = { name: string; description: string; required: boolean };

/** A finished file to deliver: an EPUB, or a publisher's PDF passed through. */
export type BuiltBook = { title: string; fileName: string; bytes: Uint8Array; summary: string };

/** What a collection can build from the page the extension is on. */
export type PageMatch = { label: string; params: Record<string, string> };

export type Collection = {
	id: string;
	title: string;
	permission: Permission;
	params: CollectionParam[];
	build(params: Record<string, string | undefined>): Promise<BuiltBook>;
	/** Offers this collection for a page; `url` is already normalized (https, canonical host). */
	match?(url: URL): PageMatch | null;
};

const churchPublisher = 'The Church of Jesus Christ of Latter-day Saints (churchofjesuschrist.org)';

function slugify(text: string) {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
}

async function packBook(book: Book): Promise<BuiltBook> {
	const epub = await buildEpub(book);
	return {
		title: book.title,
		fileName: `${book.id}.epub`,
		bytes: epub,
		summary: `${book.chapters.length} chapters, ${book.linked.length} linked articles, ${(epub.byteLength / 1024 / 1024).toFixed(1)} MB`
	};
}

const linkedParam: CollectionParam = {
	name: 'linked',
	description: `Linked pages: ${linkedModes.join(', ')}; none (the default) keeps them as web links`,
	required: false
};

function linkedMode(params: Record<string, string | undefined>) {
	const mode = params.linked ?? 'none';
	if (!linkedModes.includes(mode as LinkedMode))
		throw new Error(`--linked must be one of ${linkedModes.join(', ')}`);
	return mode as LinkedMode;
}

function requireParam(params: Record<string, string | undefined>, name: string) {
	const value = params[name];
	if (!value) throw new Error(`Missing --${name}`);
	return value;
}

async function churchCollectionBook(
	uri: string,
	params: Record<string, string | undefined>,
	overrides: Partial<Book> = {}
) {
	const region = params.region?.toLowerCase() === 'all' ? undefined : params.region;
	const { title, chapters } = await fetchChurchBook(uri, region);
	return packBook({
		id: slugify(uri),
		title,
		author: 'The Church of Jesus Christ of Latter-day Saints',
		publisher: churchPublisher,
		description: `From the Gospel Library at churchofjesuschrist.org/study${uri}. © Intellectual Reserve, Inc. Personal, non-commercial use.`,
		...(await materializeLinks(chapters, [scriptureLinks], linkedMode(params))),
		...overrides
	});
}

function issueName(year: string, month: string) {
	return new Date(Number(year), Number(month) - 1).toLocaleString('en-US', {
		month: 'long',
		year: 'numeric'
	});
}

/** The Gospel Library path segments of a churchofjesuschrist.org study page, e.g. `['liahona', '2026', '11', 'article']`. */
function studySegments(url: URL) {
	if (url.hostname !== 'www.churchofjesuschrist.org') return null;
	return parseStudyUrl(url)?.uri.split('/').filter(Boolean) ?? null;
}

const magazineCollections: Collection[] = (Object.keys(magazines) as Magazine[]).map(
	(magazine) => ({
		id: magazine,
		title: magazines[magazine],
		permission: 'pending',
		params: [
			{ name: 'issue', description: 'Issue as YYYY/MM; defaults to the newest', required: false },
			{
				name: 'region',
				description:
					'Regional pages to keep, e.g. "Australia", or "all"; defaults to "United States"',
				required: false
			},
			linkedParam
		],
		async build(params) {
			const uri = params.issue ? `/${magazine}/${params.issue}` : await latestIssueUri(magazine);
			const [, year, month] = uri.split('/').slice(1);
			const coverUrl = await issueCoverUrl(magazine, uri).catch(() => null);
			return churchCollectionBook(
				uri,
				{ ...params, region: params.region ?? 'United States' },
				{
					title: `${magazines[magazine]}, ${issueName(year, month)}`,
					coverUrl: coverUrl ?? undefined
				}
			);
		},
		match(url) {
			const [name, year, month] = studySegments(url) ?? [];
			if (name !== magazine || !/^\d{4}$/.test(year ?? '') || !/^\d{2}$/.test(month ?? ''))
				return null;
			return {
				label: `Whole issue: ${magazines[magazine]}, ${issueName(year, month)}`,
				params: { issue: `${year}/${month}` }
			};
		}
	})
);

/**
 * The publication a Gospel Library page belongs to: `/scriptures/bofm`, `/manual/<name>`,
 * or a dated one such as `/general-conference/2025/10`. Null for landing pages.
 */
function publicationUri(segments: string[]) {
	const length = /^\d{4}$/.test(segments[1] ?? '') ? 3 : 2;
	return segments.length >= length ? `/${segments.slice(0, length).join('/')}` : null;
}

function isPdf(url: URL) {
	return /\.pdf$/i.test(url.pathname);
}

const linkSources = [fairLinks, churchLinks, interpreterLinks];

function hostName(url: string) {
	return new URL(url).hostname.replace(/^www\./, '');
}

/** Builds one book from web pages: each page is a chapter, read by its site's adapter or from the extension's capture. */
async function pagesBook(params: Record<string, string | undefined>) {
	const pages = params.pages
		? parseCapturedPages(params.pages)
		: [{ url: requireParam(params, 'url') }];
	const chapters = await Promise.all(pages.map((page) => pageChapter(page, linkSources)));
	const first = pages[0];
	const title =
		params.title ||
		(chapters.length === 1
			? chapters[0].title
			: `${chapters[0].title} and ${chapters.length - 1} more`);
	const sites = [...new Set(pages.map((page) => page.siteName || hostName(page.url)))];
	const date = new Date().toISOString().slice(0, 10);
	return packBook({
		id: `${slugify(title).slice(0, 60)}-${date}`,
		title,
		author: (chapters.length === 1 && first.byline?.replace(/^by\s+/i, '')) || sites.join(', '),
		publisher: sites.join(', '),
		description: `Saved from ${pages.map((page) => page.url).join(', ')} on ${date} for personal reading.`,
		...(await materializeLinks(chapters, linkSources, linkedMode(params)))
	});
}

export const collections: Collection[] = [
	{
		id: 'interpreter-article',
		title: 'Interpreter article',
		permission: 'open',
		params: [{ name: 'url', description: 'Interpreter article URL', required: true }],
		async build(params) {
			const { slug, title, epub } = await fetchInterpreterArticle(
				new URL(requireParam(params, 'url'))
			);
			return {
				title,
				fileName: `interpreter-${slug}.epub`,
				bytes: epub,
				summary: 'official Interpreter Foundation EPUB, unchanged (CC BY-NC-ND 4.0)'
			};
		},
		match: (url) =>
			interpreterLinks.handles(url)
				? { label: 'This article (publisher’s EPUB)', params: { url: url.href } }
				: null
	},
	{
		id: 'pages',
		title: 'Web pages',
		permission: 'private',
		params: [
			{
				name: 'url',
				description: 'URL of any article; pages behind a login need the browser extension',
				required: false
			},
			{ name: 'title', description: 'Book title; defaults to the first page', required: false },
			linkedParam
		],
		build: pagesBook,
		match: (url) => (isPdf(url) ? null : { label: 'This page', params: {} })
	},
	{
		id: 'pdf',
		title: 'PDF',
		permission: 'private',
		params: [{ name: 'url', description: 'URL of a PDF file', required: true }],
		async build(params) {
			const url = requireParam(params, 'url');
			const bytes = await fetchBytes(url);
			if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-')
				throw new Error(`${url} isn’t a PDF`);
			const name = decodeURIComponent(new URL(url).pathname.split('/').at(-1)!).slice(0, -4);
			return {
				title: name.replace(/[_-]+/g, ' ').trim(),
				fileName: `${slugify(name)}.pdf`,
				bytes,
				summary: `PDF as published, ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB`
			};
		},
		match: (url) => (isPdf(url) ? { label: 'This PDF', params: { url: url.href } } : null)
	},
	{
		id: 'fair-ces-rebuttal',
		title: 'The CES Letter Rebuttal',
		permission: 'pending',
		params: [linkedParam],
		async build(params) {
			const entries = await fetchSeriesIndex(
				'https://www.fairlatterdaysaints.org/answers/Sarah_Allen_CES_Response_Posts',
				'The CES Letter Rebuttal'
			);
			const chapters = await Promise.all(
				entries.map(async (entry) => {
					const post = await fetchBlogPost(entry.url);
					return {
						title: entry.title,
						sourceUrl: entry.url,
						...cleanSeriesPost(post.content.rendered)
					};
				})
			);
			return packBook({
				id: 'fair-ces-rebuttal',
				title: 'The CES Letter Rebuttal',
				author: 'Sarah Allen',
				publisher: 'FAIR (fairlatterdaysaints.org)',
				description:
					'A 69-part response to the CES Letter, originally published on the FAIR blog, 2021–2022.',
				...(await materializeLinks(chapters, linkSources, linkedMode(params)))
			});
		},
		match: (url) =>
			url.hostname === 'www.fairlatterdaysaints.org' &&
			url.pathname === '/answers/Sarah_Allen_CES_Response_Posts'
				? { label: 'Whole series: The CES Letter Rebuttal (69 parts)', params: {} }
				: null
	},
	{
		id: 'gospel-library',
		title: 'Any Gospel Library book or manual',
		permission: 'pending',
		params: [
			{
				name: 'uri',
				description:
					'Path after churchofjesuschrist.org/study, e.g. /manual/teaching-in-the-saviors-way-2022',
				required: true
			},
			linkedParam
		],
		build: (params) => churchCollectionBook(requireParam(params, 'uri'), params),
		match(url) {
			const segments = studySegments(url);
			const uri = segments && publicationUri(segments);
			if (!uri || segments[0] in magazines) return null;
			const kind =
				segments[0] === 'scriptures' ? 'volume' : uri.split('/').length > 3 ? 'issue' : 'book';
			return { label: `Whole ${kind} (Gospel Library ${uri})`, params: { uri } };
		}
	},
	{
		id: 'book-of-mormon-topic',
		title: 'Book of Mormon study copy for a topic',
		permission: 'pending',
		params: [
			{ name: 'topic', description: 'Study topic, e.g. "Faith in Jesus Christ"', required: true },
			linkedParam
		],
		async build(params) {
			const topic = requireParam(params, 'topic');
			return churchCollectionBook('/scriptures/bofm', params, {
				id: `book-of-mormon-study-${slugify(topic)}`,
				title: `Book of Mormon — Study: ${topic}`,
				description: `A fresh copy of the Book of Mormon for studying “${topic}”. Highlight everything you find about it. From churchofjesuschrist.org. © Intellectual Reserve, Inc. Personal, non-commercial use.`
			});
		}
	},
	...magazineCollections,
	{
		id: 'interpreter-volume',
		title: 'Interpreter: A Journal of Latter-day Saint Faith and Scholarship',
		permission: 'open',
		params: [
			{ name: 'volume', description: 'Volume number; defaults to the newest', required: false }
		],
		async build(params) {
			const volume = params.volume ?? (await latestInterpreterVolume());
			return {
				title: `Interpreter, Volume ${volume}`,
				fileName: `interpreter-volume-${volume}.epub`,
				bytes: await fetchBytes(
					`https://cdn.interpreterfoundation.org/jnlepub/Interpreter-Volume-${volume}-EPUB.epub`
				),
				summary: 'official Interpreter Foundation EPUB, unchanged (CC BY-NC-ND 4.0)'
			};
		},
		match(url) {
			const volume = url.pathname.match(/^\/journal\/volume\/volume-(\d+)-\d{4}\/?$/)?.[1];
			return url.hostname === 'interpreterfoundation.org' && volume
				? { label: `Whole volume ${volume} (publisher’s EPUB)`, params: { volume } }
				: null;
		}
	}
];

/** Volumes are listed before their EPUB exists, so this returns the newest volume page with a published EPUB link. */
async function latestInterpreterVolume() {
	const journal = await fetchText('https://interpreterfoundation.org/journal', {
		maxAgeSeconds: 24 * 60 * 60
	});
	const volumes = new Map(
		[...journal.matchAll(/\/journal\/volume\/(volume-(\d+)-\d{4})/g)].map((match) => [
			Number(match[2]),
			match[1]
		])
	);
	for (const volume of [...volumes.keys()].sort((a, b) => b - a)) {
		const page = await fetchText(
			`https://interpreterfoundation.org/journal/volume/${volumes.get(volume)}`,
			{ maxAgeSeconds: 24 * 60 * 60 }
		).catch(() => '');
		if (page.includes(`Interpreter-Volume-${volume}-EPUB.epub`)) return String(volume);
	}
	throw new Error('No Interpreter volume with a published EPUB found');
}

export function findCollection(id: string) {
	return collections.find((collection) => collection.id === id);
}

/** Everything the given collections can build from a page, in catalog order. */
export function optionsForUrl(href: string, available: Collection[] = collections): PageOption[] {
	const url = normalizeUrl(href);
	if (!url) return [];
	return available.flatMap((collection) => {
		const match = collection.match?.(url);
		return match
			? [
					{
						collectionId: collection.id,
						label: match.label,
						params: match.params,
						wantsCapture: collection.id === 'pages'
					}
				]
			: [];
	});
}

/**
 * `optionsForUrl` plus a detected series. Recipes beat the heuristic: a series is only
 * offered when no recipe other than "This page" knows the site.
 */
export function optionsForPage(page: PageInfo, available: Collection[] = collections) {
	const options = optionsForUrl(page.url, available);
	if (options.length !== 1 || options[0].collectionId !== 'pages' || !page.links) return options;
	const series = detectSeries(page.url, page.title ?? '', page.links);
	if (!series) return options;
	const seriesOption: PageOption = {
		collectionId: 'pages',
		label: `Whole series: ${series.title || 'this series'} (${series.parts.length} parts)`,
		params: {
			pages: JSON.stringify(series.parts),
			...(series.title ? { title: series.title } : {})
		},
		wantsCapture: false
	};
	return [...options, seriesOption];
}

/** Options for a bare link (one shared with Claude): fetches the page for its title and links, so series show up too. */
export async function optionsForLink(url: string, available: Collection[] = collections) {
	const options = optionsForUrl(url, available);
	if (options.length !== 1 || options[0].collectionId !== 'pages') return options;
	const html = await fetchText(url, { maxAgeSeconds: 60 * 60 }).catch(() => '');
	const title = loadFragment(html)('title').first().text().trim();
	return optionsForPage({ url, title, links: pageLinks(html, url) }, available);
}
