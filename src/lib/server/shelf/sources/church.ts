import type { Cheerio } from 'cheerio';
import type { AnyNode } from 'domhandler';
import { fetchText } from '../http';
import type { Chapter, LinkSource } from '../model';
import { escapeXml, loadFragment, sanitize, serialize } from '../xhtml';

type StudyFootnote = { id: string; marker?: string; text: string };
type StudyPage = {
	meta: { title: string };
	content: { body: string; footnotes?: Record<string, StudyFootnote> };
};

type TocEntry = {
	content?: { uri: string; title: string };
	section?: { title?: string; entries?: TocEntry[] };
};
type Toc = { title: string; uri: string; entries: TocEntry[] };

export type StudyReference = { uri: string; verses: number[] };

const origin = 'https://www.churchofjesuschrist.org';
const imageWidth = 1000;
const daySeconds = 24 * 60 * 60;

function studyUrl(uri: string) {
	return `${origin}/study${uri}?lang=eng`;
}

function expandVerses(spec: string): number[] {
	return spec
		.replace(/p/g, '')
		.split(',')
		.flatMap((part) => {
			const [start, end = start] = part.split(/[-–]/).map(Number);
			if (!start || !end || end < start) return [];
			return Array.from({ length: end - start + 1 }, (_, i) => start + i);
		});
}

/**
 * Reads the content URI and any cited verses from a churchofjesuschrist.org study link.
 * Verses come either from the last path segment (`/alma/18.24-28`) or the `id` query (`id=p27,p30`).
 */
export function parseStudyUrl(url: URL): StudyReference | null {
	if (!url.pathname.startsWith('/study/')) return null;
	const segments = url.pathname.slice('/study'.length).split('/');
	const [last, verseSpec] = decodeURIComponent(segments.pop() ?? '').split('.');
	const idSpec = url.searchParams.get('id');
	return {
		uri: [...segments, last].join('/'),
		verses: expandVerses(verseSpec ?? idSpec ?? '')
	};
}

function formatVerses(verses: number[]) {
	const ranges: string[] = [];
	for (let i = 0; i < verses.length; i++) {
		const start = verses[i];
		while (verses[i + 1] === verses[i] + 1) i++;
		ranges.push(start === verses[i] ? `${start}` : `${start}–${verses[i]}`);
	}
	return ranges.join(', ');
}

/**
 * Turns a study page into book XHTML: just the cited verses for scripture, or the whole
 * page. Whole pages keep their byline, kicker and chapter summary, and their numbered
 * footnotes; scripture study notes (the a/b/c cross-reference markers) are dropped.
 */
export function renderStudyPage(page: StudyPage, verses: number[]) {
	const $ = loadFragment(page.content.body);
	$('p.reference, p.short-reference, p.title-number, header h1').remove();
	$('a.study-note-ref').each((_, ref) => {
		$(ref).replaceWith($(ref).text());
	});
	if (verses.length) {
		const wanted = new Set(verses.map((verse) => `p${verse}`));
		const html = $('p.verse')
			.filter((_, verse) => wanted.has($(verse).attr('id') ?? ''))
			.toArray()
			.map((verse) => serialize($, verse))
			.join('');
		return { title: `${page.meta.title}:${formatVerses(verses)}`, html: sanitize(html) };
	}

	$('header').each((_, header) => {
		$(header).replaceWith($(header).contents());
	});
	$('p.study-summary, p.kicker').each((_, summary) => {
		$(summary).html(`<em>${$(summary).html() ?? ''}</em>`);
	});
	$('img').each((_, image) => {
		const src = $(image).attr('src') ?? '';
		$(image).attr(
			'src',
			src.replace(/\/full\/[^/]+\/0\/default/, `/full/!${imageWidth},/0/default`)
		);
	});
	const referenced = new Set(
		$('a.note-ref')
			.toArray()
			.map((ref) => ($(ref).attr('href') ?? '').slice(1))
	);
	$('a.note-ref').each((_, ref) => {
		const marker = $(ref).find('sup.marker').attr('data-value') ?? '';
		$(ref).html(`<sup>${escapeXml(marker)}</sup>`);
	});
	const footnotes = Object.values(page.content.footnotes ?? {})
		.filter((note) => referenced.has(note.id))
		.map((note) => `<li id="${note.id}">${note.text}</li>`)
		.join('');
	const notesHtml = footnotes ? `<h2>Notes</h2><ol>${footnotes}</ol>` : '';
	return { title: page.meta.title, html: sanitize(serialize($) + notesHtml) };
}

/**
 * Reads the article out of a served study page. The page lists its footnotes by marker
 * ("1."), so each is matched to the id its reference in the text points at (`#note1`).
 */
export function parseStudyPage(html: string): StudyPage {
	const $ = loadFragment(html);
	const article = $('article[data-uri]').first();
	const body = article.children('.body');
	if (!body.length) throw new Error('No article found on the study page');
	const idByMarker = new Map(
		article
			.find('a.note-ref')
			.toArray()
			.map((ref) => [
				$(ref).find('sup.marker').attr('data-value') ?? '',
				($(ref).attr('href') ?? '').slice(1)
			])
	);
	const footnotes: Record<string, StudyFootnote> = {};
	body
		.children('footer')
		.find('li[data-full-marker]')
		.each((_, note) => {
			const id = idByMarker.get(($(note).attr('data-full-marker') ?? '').replace(/\.$/, ''));
			if (id) footnotes[id] = { id, text: $(note).html() ?? '' };
		});
	body.children('footer').remove();
	body.find('nav, link, noscript').remove();
	body.find('a[href*="/imgs/"]:has(img)').each((_, link) => {
		$(link).replaceWith($(link).contents());
	});
	return {
		meta: { title: $('title').not('svg title').first().text().trim() },
		content: { body: (body.html() ?? '').trim(), footnotes }
	};
}

async function fetchStudyPage(uri: string) {
	return parseStudyPage(await fetchText(studyUrl(uri)));
}

/**
 * Reads a publication's served contents page. Handbook-style chapters are listed as a
 * section of links into one page (`…/3-principles#title_number2`), which become one entry.
 */
export function parseToc(html: string, uri: string): Toc {
	const $ = loadFragment(html);
	const manifest = $('nav.manifest').first();
	if (!manifest.length) throw new Error(`No table of contents found for ${uri}`);
	const readUrl = (link: AnyNode) => new URL($(link).attr('href')!, origin);
	const readList = (list: Cheerio<AnyNode>): TocEntry[] =>
		list
			.children('li')
			.toArray()
			.flatMap((node): TocEntry[] => {
				const item = $(node);
				const nested = item.find('ul').first();
				if (nested.length) {
					const title = item.find('.title').first().text().trim();
					const urls = nested.find('a[href^="/study/"]').toArray().map(readUrl);
					const [first] = urls;
					const isOnePage =
						first && urls.every((url) => url.hash && url.pathname === first.pathname);
					return isOnePage
						? [{ content: { uri: first.pathname.slice('/study'.length), title } }]
						: [{ section: { title, entries: readList(nested) } }];
				}
				const link = item.find('a[href^="/study/"]').first();
				if (!link.length) return [];
				return [
					{
						content: {
							uri: readUrl(link[0]).pathname.slice('/study'.length),
							title: link.find('[class*="headings"]').first().text().trim() || link.text().trim()
						}
					}
				];
			});
	return {
		title: $('h1').first().text().trim(),
		uri,
		entries: manifest
			.children()
			.toArray()
			.flatMap((node) => {
				const block = $(node);
				if (!block.is('section')) return block.is('ul') ? readList(block) : [];
				const title = block.children('header').find('.title').first().text().trim();
				return [{ section: { title, entries: readList(block.children('ul')) } }];
			})
	};
}

/**
 * Flattens a table of contents into readable pages, skipping the "Contents" index pages.
 * Given a `region`, a magazine's "Regional Articles" keep only the sections whose title
 * contains it (e.g. "United States"), the way a printed edition carries one region's pages.
 */
export function tocPages(toc: Toc, region?: string) {
	const pages: { uri: string; title: string; section?: string }[] = [];
	const walk = (entries: TocEntry[], section?: string) => {
		for (const entry of entries) {
			const otherRegion =
				region &&
				/^Regional/i.test(section ?? '') &&
				!entry.section?.title?.toLowerCase().includes(region.toLowerCase());
			if (entry.section && otherRegion) continue;
			if (entry.section) walk(entry.section.entries ?? [], entry.section.title ?? section);
			else if (entry.content && entry.content.title !== 'Contents' && entry.content.uri !== toc.uri)
				pages.push({ ...entry.content, section });
		}
	};
	walk(toc.entries);
	return pages;
}

/** Fetches a whole Gospel Library publication (book, manual, scripture volume or magazine issue) as chapters. */
export async function fetchChurchBook(
	uri: string,
	region?: string
): Promise<{ title: string; chapters: Chapter[] }> {
	const toc = parseToc(await fetchText(studyUrl(uri), { maxAgeSeconds: daySeconds }), uri);
	const chapters = await Promise.all(
		tocPages(toc, region).map(async (entry) => ({
			title: entry.title.replace(/\u00a0/g, ' '),
			section: entry.section,
			sourceUrl: studyUrl(entry.uri),
			html: renderStudyPage(await fetchStudyPage(entry.uri), []).html,
			notes: []
		}))
	);
	return { title: toc.title, chapters };
}

export const magazines = {
	liahona: 'Liahona',
	friend: 'Friend',
	ftsoy: 'For the Strength of Youth'
} as const;
export type Magazine = keyof typeof magazines;

function magazineSlug(magazine: Magazine) {
	return magazine === 'ftsoy' ? 'for-the-strength-of-youth' : magazine;
}

function fetchMagazineLanding(magazine: Magazine) {
	return fetchText(studyUrl(`/magazines/${magazineSlug(magazine)}`), { maxAgeSeconds: daySeconds });
}

/** Finds the newest issue (e.g. `/liahona/2026/12`) listed on a magazine's landing page, refreshed daily. */
export async function latestIssueUri(magazine: Magazine) {
	const landing = await fetchMagazineLanding(magazine);
	const issues = [
		...landing.matchAll(new RegExp(`/study(/${magazine}/\\d{4}/\\d{2})\\b`, 'g'))
	].map((match) => match[1]);
	if (!issues.length) throw new Error(`No issues found for ${magazine}`);
	return issues.sort().at(-1)!;
}

/** The issue's printed cover, as shown on the magazine's landing page; null when it isn't listed. */
export async function issueCoverUrl(magazine: Magazine, uri: string) {
	const $ = loadFragment(await fetchMagazineLanding(magazine));
	const src = $(`a[href^="/study${uri}?"] img`).first().attr('src');
	return src?.replace(/\/full\/[^/]+\/0\/default/, '/full/!1600,/0/default') ?? null;
}

export const churchLinks: LinkSource = {
	handles(url) {
		return url.hostname === 'www.churchofjesuschrist.org' && parseStudyUrl(url) !== null;
	},
	key(url) {
		const reference = parseStudyUrl(url)!;
		return `church:${reference.uri}:${reference.verses.join(',')}`;
	},
	async fetch(url) {
		const { uri, verses } = parseStudyUrl(url)!;
		const page = await fetchStudyPage(uri);
		return {
			...renderStudyPage(page, verses),
			sourceUrl: url.href,
			group: uri.startsWith('/scriptures/') ? 'Scriptures' : 'Church'
		};
	},
	popup: (url) => parseStudyUrl(url)!.uri.startsWith('/scriptures/')
};

/** Church links limited to scripture, for Church books whose other links (talks, manuals) would balloon the appendix. */
export const scriptureLinks: LinkSource = {
	...churchLinks,
	handles: (url) => churchLinks.handles(url) && churchLinks.popup!(url)
};
