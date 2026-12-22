import { and, desc, eq, inArray } from 'drizzle-orm';
import { join } from 'node:path';
import type { DeliveryRequest, DeliverySummary } from '../api';
import { db } from './db';
import { delivery, device } from './db/schema';
import { findCollection, type Collection } from './shelf/collections';
import { emailBook } from './shelf/delivery/email';
import { buildEpub } from './shelf/epub';

const booksDir = process.env.SHELF_BOOKS_DIR ?? '.cache/books';
const allowlist = new Set(
	(process.env.SHELF_ALLOWLIST ?? '')
		.split(',')
		.map((email) => email.trim().toLowerCase())
		.filter(Boolean)
);

/** Collections still waiting on the publisher's permission are only offered to allowlisted users. */
export function canUseCollection(collection: Collection, email: string) {
	return collection.permission === 'open' || allowlist.has(email.toLowerCase());
}

export async function userOwnsDevice(userId: string, deviceId: number) {
	const [owned] = await db
		.select({ id: device.id })
		.from(device)
		.where(and(eq(device.id, deviceId), eq(device.userId, userId)));
	return Boolean(owned);
}

export async function deliverySummaries(userId: string, limit: number): Promise<DeliverySummary[]> {
	return (await recentDeliveries(userId, limit)).map((row) => ({
		id: row.id,
		title: row.title ?? findCollection(row.collectionId)?.title ?? row.collectionId,
		status: row.status,
		error: row.error,
		createdAt: row.createdAt.toISOString()
	}));
}

export function recentDeliveries(userId: string, limit: number) {
	return db
		.select()
		.from(delivery)
		.where(eq(delivery.userId, userId))
		.orderBy(desc(delivery.createdAt))
		.limit(limit);
}

export function deliveryFile(id: number) {
	return join(booksDir, `${id}.epub`);
}

let queue = Promise.resolve();

function enqueue(id: number) {
	queue = queue.then(() => processDelivery(id));
}

async function processDelivery(id: number) {
	const [row] = await db.select().from(delivery).where(eq(delivery.id, id));
	if (!row) return;
	try {
		await db.update(delivery).set({ status: 'building' }).where(eq(delivery.id, id));
		const collection = findCollection(row.collectionId);
		if (!collection) throw new Error(`Unknown collection ${row.collectionId}`);
		const book = await collection.build(row.params);
		await db
			.update(delivery)
			.set({ title: book.title, fileName: book.fileName })
			.where(eq(delivery.id, id));

		const [target] = row.deviceId
			? await db.select().from(device).where(eq(device.id, row.deviceId))
			: [];
		if (target) {
			await emailBook({
				to: target.address,
				fileName: book.fileName,
				bytes: book.bytes,
				title: book.title
			});
		} else {
			await Bun.write(deliveryFile(id), book.bytes);
		}
		await db
			.update(delivery)
			.set({ status: target ? 'sent' : 'ready', finishedAt: new Date() })
			.where(eq(delivery.id, id));
	} catch (error) {
		console.error(`Delivery ${id} failed`, error);
		await db
			.update(delivery)
			.set({ status: 'failed', error: (error as Error).message, finishedAt: new Date() })
			.where(eq(delivery.id, id));
	}
}

/** Checks a delivery request from the extension or Claude and queues it; throws a message fit to show. */
export async function queueDelivery(
	user: { id: string; email: string },
	{ collectionId, params, deviceId }: DeliveryRequest
) {
	const collection = findCollection(collectionId);
	if (!collection || !canUseCollection(collection, user.email))
		throw new Error('That recipe isn’t available');
	if (Object.values(params).some((value) => typeof value !== 'string'))
		throw new Error('Params must be strings');
	const missing = collection.params.find((param) => param.required && !params[param.name]);
	if (missing) throw new Error(`Missing ${missing.name}`);
	if (deviceId !== null && !(await userOwnsDevice(user.id, deviceId)))
		throw new Error('Pick one of your e-readers');
	return requestDelivery({ userId: user.id, deviceId, collectionId: collection.id, params });
}

export async function requestDelivery(request: {
	userId: string;
	deviceId: number | null;
	collectionId: string;
	params: Record<string, string>;
}) {
	const [row] = await db.insert(delivery).values(request).returning({ id: delivery.id });
	enqueue(row.id);
	return row.id;
}

/** Re-queues deliveries interrupted by a restart or deploy. */
export async function resumeDeliveries() {
	const unfinished = await db
		.select({ id: delivery.id })
		.from(delivery)
		.where(inArray(delivery.status, ['queued', 'building']));
	for (const { id } of unfinished) enqueue(id);
}

export async function sendTestDocument(userId: string, deviceId: number) {
	const [target] = await db
		.select()
		.from(device)
		.where(and(eq(device.id, deviceId), eq(device.userId, userId)));
	if (!target) throw new Error('Device not found');
	const epub = await buildEpub({
		id: `shelf-test-${target.id}`,
		title: 'Shelf test',
		author: 'Shelf',
		publisher: 'Shelf',
		description: 'A test delivery.',
		chapters: [
			{
				title: 'It works',
				sourceUrl: 'https://shelf.ebrouwer.dev',
				html: '<p>If you can read this on your e-reader, Shelf can deliver to it. You can delete this document.</p>',
				notes: []
			}
		],
		linked: []
	});
	await emailBook({
		to: target.address,
		fileName: 'shelf-test.epub',
		bytes: epub,
		title: 'Shelf test'
	});
	await db.update(device).set({ testSentAt: new Date() }).where(eq(device.id, deviceId));
}
