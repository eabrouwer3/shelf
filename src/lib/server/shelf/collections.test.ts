import { describe, expect, it } from 'bun:test';
import { optionsForUrl } from './collections';

const labels = (url: string) =>
	optionsForUrl(url).map(({ collectionId, params }) => ({ collectionId, params }));

describe('optionsForUrl', () => {
	it('offers any web page as a captured page', () => {
		expect(optionsForUrl('https://example.org/essay')).toEqual([
			{ collectionId: 'pages', label: 'This page', params: {}, wantsCapture: true }
		]);
		expect(optionsForUrl('about:blank')).toEqual([]);
	});

	it('passes a linked PDF through instead of reading it as an article', () => {
		expect(labels('https://example.org/files/A_Reply.pdf')).toEqual([
			{ collectionId: 'pdf', params: { url: 'https://example.org/files/A_Reply.pdf' } }
		]);
	});

	it('offers the whole issue on a magazine article', () => {
		expect(
			labels('https://www.churchofjesuschrist.org/study/liahona/2026/11/12-some-article?lang=eng')
		).toEqual([
			{ collectionId: 'pages', params: {} },
			{ collectionId: 'liahona', params: { issue: '2026/11' } }
		]);
		expect(optionsForUrl('https://churchofjesuschrist.org/study/liahona/2026/11')[1].label).toBe(
			'Whole issue: Liahona, November 2026'
		);
	});

	it('offers the whole publication on other Gospel Library pages', () => {
		expect(
			labels('https://www.churchofjesuschrist.org/study/scriptures/bofm/alma/32?lang=eng')[1]
		).toEqual({ collectionId: 'gospel-library', params: { uri: '/scriptures/bofm' } });
		expect(
			labels('https://www.churchofjesuschrist.org/study/general-conference/2025/10/57talk')[1]
		).toEqual({ collectionId: 'gospel-library', params: { uri: '/general-conference/2025/10' } });
		expect(labels('https://www.churchofjesuschrist.org/study/scriptures')).toHaveLength(1);
	});

	it('offers publisher EPUBs for Interpreter articles and volumes', () => {
		expect(labels('https://interpreterfoundation.org/journal/some-article/')[0]).toEqual({
			collectionId: 'interpreter-article',
			params: { url: 'https://interpreterfoundation.org/journal/some-article/' }
		});
		expect(labels('https://interpreterfoundation.org/journal/volume/volume-69-2025/')).toEqual([
			{ collectionId: 'pages', params: {} },
			{ collectionId: 'interpreter-volume', params: { volume: '69' } }
		]);
	});

	it('offers the whole CES Letter Rebuttal on its index page', () => {
		expect(
			labels('https://www.fairlatterdaysaints.org/answers/Sarah_Allen_CES_Response_Posts')[1]
		).toEqual({ collectionId: 'fair-ces-rebuttal', params: {} });
	});
});
