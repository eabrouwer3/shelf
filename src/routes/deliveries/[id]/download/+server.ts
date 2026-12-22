import { db } from '#lib/server/db/index.ts';
import { delivery } from '#lib/server/db/schema.ts';
import { deliveryFile } from '#lib/server/deliveries.ts';
import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals }) => {
	const [row] = await db
		.select()
		.from(delivery)
		.where(and(eq(delivery.id, Number(params.id)), eq(delivery.userId, locals.user!.id)));
	const file = row?.status === 'ready' ? Bun.file(deliveryFile(row.id)) : null;
	if (!row || !file || !(await file.exists())) error(404, 'Not found');
	return new Response(file, {
		headers: {
			'content-type': row.fileName?.endsWith('.pdf') ? 'application/pdf' : 'application/epub+zip',
			'content-disposition': `attachment; filename="${row.fileName ?? `${row.id}.epub`}"`
		}
	});
};
