import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithOptionalUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { findOwnedUploadSession, parseSessionMetadata } from '@/utils/UploadSessions.js';

export const schema = {
	summary: 'Get upload session',
	description: 'Returns the uploaded chunks, status and result of an upload session so it can be resumed.',
	tags: ['Files'],
	params: z.object({ uuid: z.string() }),
	response: {
		200: z.object({
			uuid: z.string(),
			name: z.string(),
			size: z.number(),
			type: z.string(),
			chunkSize: z.number(),
			totalChunks: z.number(),
			status: z.string(),
			uploadedChunks: z.array(z.number()),
			expiresAt: z.date(),
			metadata: z.record(z.string(), z.unknown()).optional(),
			result: z.any().optional()
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/upload/sessions/:uuid',
	method: 'get',
	middlewares: [{ name: 'apiKey' }, { name: 'auth', optional: true }]
};

export const run = async (req: RequestWithOptionalUser, res: FastifyReply) => {
	const { uuid } = req.params as { uuid: string };
	const session = await findOwnedUploadSession(uuid, req);
	if (!session) {
		void res.notFound('Upload session not found');
		return;
	}
	if (session.expiresAt.getTime() <= Date.now()) {
		void res.notFound('Upload session expired');
		return;
	}

	const chunks = await prisma.uploadChunks.findMany({
		where: { sessionId: session.id },
		orderBy: { index: 'asc' },
		select: { index: true }
	});

	let result: unknown;
	if (session.result) {
		try {
			result = JSON.parse(session.result);
		} catch {
			result = undefined;
		}
	}

	return res.send({
		uuid: session.uuid,
		name: session.name,
		size: Number(session.size),
		type: session.type,
		chunkSize: session.chunkSize,
		totalChunks: session.totalChunks,
		status: session.status,
		uploadedChunks: chunks.map(chunk => chunk.index),
		expiresAt: session.expiresAt,
		metadata: parseSessionMetadata(session.metadata),
		...(result === undefined ? {} : { result })
	});
};
