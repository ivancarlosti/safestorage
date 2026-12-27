import { once } from 'node:events';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithOptionalUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { SETTINGS } from '@/structures/settings.js';
import { consumeAnonymousUploadSlot, getAnonymousUploadMaxSize } from '@/utils/AnonymousUploadLimiter.js';
import { constructFilePublicLink, deleteTmpFile, handleUploadFile, tmpUploadPath } from '@/utils/File.js';
import { logError } from '@/utils/Logger.js';
import { sendUploadTargetError, validateUploadTarget } from '@/utils/UploadHelpers.js';
import { notifyUpload } from '@/utils/UploadNotifications.js';
import {
	findOwnedUploadSession,
	parseSessionMetadata,
	removeUploadSessionDir,
	uploadSessionChunkPath
} from '@/utils/UploadSessions.js';
import { getUsedQuota } from '@/utils/User.js';
import { getHost } from '@/utils/Util.js';

export const schema = {
	summary: 'Complete upload session',
	description: 'Assembles the uploaded chunks, runs the regular upload pipeline and returns the finished file.',
	tags: ['Files'],
	params: z.object({ uuid: z.string() }),
	response: {
		200: z.any().describe('The finished file with its public links.'),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/upload/sessions/:uuid/complete',
	method: 'post',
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
	if (session.status === 'completed') {
		// Idempotent completion: return the stored result.
		try {
			return res.send(JSON.parse(session.result ?? '{}'));
		} catch {
			void res.badRequest('Upload session already completed');
			return;
		}
	}
	if (session.status !== 'uploading') {
		void res.conflict('Upload session cannot be completed');
		return;
	}

	const chunks = await prisma.uploadChunks.findMany({
		where: { sessionId: session.id },
		orderBy: { index: 'asc' }
	});
	if (chunks.length !== session.totalChunks) {
		const uploaded = new Set(chunks.map(chunk => chunk.index));
		const missing: number[] = [];
		for (let index = 1; index <= session.totalChunks; index++) {
			if (!uploaded.has(index)) missing.push(index);
		}
		void res.badRequest(`Not all chunks were uploaded; missing chunks: ${missing.join(', ')}`);
		return;
	}
	const receivedSize = chunks.reduce((total, chunk) => total + chunk.size, 0);
	if (receivedSize !== Number(session.size)) {
		void res.badRequest('The uploaded size does not match the session size');
		return;
	}

	const validation = await validateUploadTarget({
		albumUuid: session.albumUuid ?? undefined,
		linkIdentifier: session.linkIdentifier ?? undefined,
		user: session.userId === null ? undefined : req.user
	});
	if ('error' in validation) {
		sendUploadTargetError(res, validation);
		return;
	}
	const { target } = validation;
	const anonymous = session.userId === null || target.type === 'link';
	const maxSize = anonymous ? getAnonymousUploadMaxSize() : SETTINGS.maxSize;
	if (Number(session.size) > maxSize) {
		void res.payloadTooLarge('File is too big');
		return;
	}

	if (target.type !== 'link') {
		const quota = await getUsedQuota(session.userId ?? (req.user?.id as number), Number(session.size));
		if (quota?.overQuota) {
			void res.forbidden('You are over your storage quota');
			return;
		}
	}

	if (anonymous) {
		const limiter = consumeAnonymousUploadSlot(req.ip);
		if (!limiter.allowed) {
			void res
				.code(429)
				.header('Retry-After', String(limiter.retryAfter))
				.send({ message: 'Too many anonymous uploads, please try again later' });
			return;
		}
	}

	const extension = path.extname(session.name);
	const assembledPath = path.join(tmpUploadPath, `session-${session.uuid}${extension}`);
	try {
		const writeStream = createWriteStream(assembledPath);
		for (const chunk of chunks) {
			const readStream = createReadStream(uploadSessionChunkPath(uuid, chunk.index));
			for await (const piece of readStream) {
				if (!writeStream.write(piece)) {
					await once(writeStream, 'drain');
				}
			}
		}
		writeStream.end();
		await finished(writeStream);
	} catch (error) {
		logError(req.log, 'Could not assemble the upload session chunks', error);
		await deleteTmpFile(assembledPath);
		void res.internalServerError('Could not assemble the uploaded file');
		return;
	}

	try {
		const metadata = parseSessionMetadata(session.metadata);
		const uploadedFile = await handleUploadFile({
			user: session.userId === null ? undefined : req.user,
			ip: req.ip,
			upload: {
				name: session.name,
				path: assembledPath,
				type: session.type,
				size: String(receivedSize),
				...metadata
			},
			album: target.albumId
		});

		const linkData = constructFilePublicLink({
			req,
			fileName: uploadedFile.name,
			uuid: uploadedFile.uuid
		});
		const fileWithLink = { ...uploadedFile, ...linkData };

		await prisma.$transaction([
			prisma.uploadChunks.deleteMany({ where: { sessionId: session.id } }),
			prisma.uploadSessions.update({
				where: { id: session.id },
				data: {
					status: 'completed',
					result: JSON.stringify(fileWithLink)
				}
			})
		]);
		await removeUploadSessionDir(uuid);

		await res.send(fileWithLink);

		void notifyUpload({
			file: uploadedFile,
			links: linkData,
			origin: (req.headers.origin as string | undefined) ?? getHost(req),
			target,
			uploader: req.user?.username
		});
	} catch (error) {
		logError(req.log, 'Could not finalize the upload session', error);
		await deleteTmpFile(assembledPath);
		await prisma.uploadSessions
			.update({ where: { id: session.id }, data: { status: 'failed' } })
			.catch(() => undefined);
		void res.internalServerError('Could not finalize the uploaded file');
	}
};
