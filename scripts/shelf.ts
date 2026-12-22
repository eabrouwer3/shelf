import { parseArgs } from 'node:util';
import { collections, findCollection } from '../src/lib/server/shelf/collections';
import { emailBook } from '../src/lib/server/shelf/delivery/email';

const paramNames = [
	...new Set(collections.flatMap((collection) => collection.params.map((param) => param.name)))
];

const usage = `Usage:
  bun shelf list
  bun shelf build <collection> [--param value ...] [-o out.epub]
  bun shelf send <collection> [--param value ...] --to you@kindle.com`;

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		out: { type: 'string', short: 'o' },
		to: { type: 'string' },
		...Object.fromEntries(paramNames.map((name) => [name, { type: 'string' as const }]))
	}
});
const [command, collectionId] = positionals;

if (command === 'list') {
	for (const collection of collections) {
		console.log(
			`${collection.id.padEnd(22)} ${collection.permission.padEnd(8)} ${collection.title}`
		);
		for (const param of collection.params)
			console.log(
				`${''.padEnd(32)}--${param.name}${param.required ? '' : ' (optional)'}: ${param.description}`
			);
	}
	process.exit(0);
}

const collection = collectionId ? findCollection(collectionId) : undefined;
if (!['build', 'send'].includes(command) || !collection || (command === 'send' && !values.to)) {
	console.error(usage);
	process.exit(1);
}

const optionValues = values as Record<string, string | undefined>;
const params = Object.fromEntries(paramNames.map((name) => [name, optionValues[name]]));
const book = await collection.build(params);
console.log(`Built ${book.fileName}: ${book.summary}`);

if (command === 'build') {
	const out = values.out ?? `build/books/${book.fileName}`;
	await Bun.write(out, book.bytes);
	console.log(`Wrote ${out}`);
} else {
	await emailBook({
		to: values.to!,
		fileName: book.fileName,
		bytes: book.bytes,
		title: book.title
	});
	console.log(`Sent to ${values.to}`);
}
