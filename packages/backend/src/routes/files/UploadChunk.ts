import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyReply } from 'fastify';
import jetpack from 'fs-jetpack';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithOptionalUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { findOwnedUploadSession, uploadSessionChunkDir, uploadSessionChunkPath } from '@/utils/UploadSessions.js';

export const schema = {
	summary: 'Upload a session chunk',
	description:
		'Uploads one raw binary chunk (application/octet-stream) of a resumable upload session. Idempotent per chunk index.',
	tags: ['Files'],
	params: z.object({
		uuid: z.string(),
		index: z.coerce.number().int().min(1)
	}),
	response: {
		200: z.object({
			index: z.number(),
			uploaded: z.boolean(),
			received: z.number()
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/upload/sessions/:uuid/chunks/:index',
	method: 'put',
	middlewares: [{ name: 'apiKey' }, { name: 'auth', optional: true }]
};

export const run = async (req: RequestWithOptionalUser, res: FastifyReply) => {
	const { uuid, index } = req.params as { uuid: string; index: number };
	const session = await findOwnedUploadSession(uuid, req);
	if (!session) {
		void res.notFound('Upload session not found');
		return;
	}
	if (session.expiresAt.getTime() <= Date.now()) {
		void res.notFound('Upload session expired');
		return;
	}
	if (session.status !== 'uploading') {
		void res.conflict('Upload session is not accepting chunks');
		return;
	}
	if (index < 1 || index > session.totalChunks) {
		void res.badRequest('Chunk index is out of range');
		return;
	}

	const maxChunkSize = index === session.totalChunks ? session.chunkSize + 1024 : session.chunkSize + 1024;
	const stream = req.body as Readable | undefined;
	if (!stream || typeof stream.pipe !== 'function') {
		void res.badRequest('Chunk body must be application/octet-stream');
		return;
	}

	await jetpack.dirAsync(uploadSessionChunkDir(uuid));
	const finalPath = uploadSessionChunkPath(uuid, index);
	const tmpPath = `${finalPath}.part`;
	let received = 0;
	const hash = createHash('sha256');

	/* eslint-disable promise/prefer-await-to-callbacks */
	const limiter = new Transform({
		transform(chunk: Buffer, _encoding, callback) {
			received += chunk.length;
			if (received > maxChunkSize) {
				callback(new Error('Chunk is too big'));
				return;
			}
			hash.update(chunk);
			callback(null, chunk);
		}
	});
	/* eslint-enable promise/prefer-await-to-callbacks */

	try {
		await pipeline(stream, limiter, createWriteStream(tmpPath, { flags: 'w' }));
		if (received === 0) throw new Error('Chunk is empty');
		await rename(tmpPath, finalPath);

		await prisma.uploadChunks.upsert({
			where: { sessionId_index: { sessionId: session.id, index } },
			create: {
				sessionId: session.id,
				index,
				size: received,
				hash: hash.digest('hex')
			},
			update: {
				size: received,
				hash: hash.digest('hex')
			}
		});

		return res.send({ index, uploaded: true, received });
	} catch (error: any) {
		await rm(tmpPath, { force: true }).catch(() => undefined);
		if (error?.message === 'Chunk is too big') {
			void res.payloadTooLarge('Chunk is too big');
			return;
		}
		if (error?.message === 'Chunk is empty') {
			void res.badRequest('Chunk is empty');
			return;
		}
		void res.internalServerError('Could not store the upload chunk');
	}
};
