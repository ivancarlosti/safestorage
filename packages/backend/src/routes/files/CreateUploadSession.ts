import path from 'node:path';
import type { FastifyReply } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { SETTINGS } from '@/structures/settings.js';
import { getAnonymousUploadMaxSize } from '@/utils/AnonymousUploadLimiter.js';
import { logError } from '@/utils/Logger.js';
import { normalizeContentType, sendUploadTargetError, validateUploadTarget } from '@/utils/UploadHelpers.js';
import { UPLOAD_SESSION_TTL_MS, generateSessionToken, hashSessionToken } from '@/utils/UploadSessions.js';
import { getUsedQuota } from '@/utils/User.js';

const sessionResponseSchema = z.object({
	uuid: z.string(),
	name: z.string(),
	size: z.number(),
	type: z.string(),
	chunkSize: z.number(),
	totalChunks: z.number(),
	status: z.string(),
	expiresAt: z.date(),
	sessionToken: z.string().optional(),
	uploadedChunks: z.array(z.number()).optional(),
	result: z.any().optional()
});

export const schema = {
	summary: 'Create resumable upload session',
	description: 'Creates a server-tracked upload session that can be resumed after a reload or dropped connection.',
	tags: ['Files'],
	headers: z.object({
		albumuuid: z.string().optional(),
		albumlink: z.string().optional()
	}),
	body: z.object({
		name: z.string().min(1),
		size: z.number().int().min(1),
		type: z.string().optional(),
		sourceUrl: z.string().optional(),
		sourceCreator: z.string().optional(),
		sourceCreatorUrl: z.string().optional(),
		sourceTitle: z.string().optional(),
		sourceNotes: z.string().optional(),
		sourcePublishedDate: z.string().optional()
	}),
	response: {
		200: sessionResponseSchema,
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/upload/sessions',
	method: 'post',
	middlewares: [{ name: 'apiKey' }, { name: 'auth', optional: true }]
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (SETTINGS.useNetworkStorage) {
		void res.badRequest(
			'Chunked upload sessions are only available for local storage; use the S3 upload endpoints'
		);
		return;
	}

	const body = req.body as {
		name: string;
		size: number;
		sourceCreator?: string;
		sourceCreatorUrl?: string;
		sourceNotes?: string;
		sourcePublishedDate?: string;
		sourceTitle?: string;
		sourceUrl?: string;
		type?: string;
	};

	const validation = await validateUploadTarget({
		albumUuid: req.headers.albumuuid as string | undefined,
		linkIdentifier: req.headers.albumlink as string | undefined,
		user: req.user
	});
	if ('error' in validation) {
		sendUploadTargetError(res, validation);
		return;
	}
	const { target } = validation;
	const anonymous = !req.user || target.type === 'link';
	const maxSize = anonymous ? getAnonymousUploadMaxSize() : SETTINGS.maxSize;

	if (body.size > maxSize) {
		void res.payloadTooLarge('File is too big');
		return;
	}

	const extension = path.extname(body.name).toLowerCase();
	if (!extension && SETTINGS.blockNoExtension) {
		void res.badRequest('File needs an extension');
		return;
	}
	if (SETTINGS.blockedExtensions.includes(extension)) {
		void res.badRequest('File type is not allowed.');
		return;
	}

	if (target.type !== 'link') {
		const quota = await getUsedQuota(req.user?.id as number);
		if (quota?.overQuota) {
			void res.forbidden('You are over your storage quota');
			return;
		}
	}

	const chunkSize = SETTINGS.chunkSize > 0 ? SETTINGS.chunkSize : 81_000_000;
	const totalChunks = Math.max(1, Math.ceil(body.size / chunkSize));
	if (totalChunks > 100_000) {
		void res.payloadTooLarge('File is too big');
		return;
	}

	const sessionToken = req.user ? undefined : generateSessionToken();
	const metadata = {
		sourceUrl: body.sourceUrl,
		sourceCreator: body.sourceCreator,
		sourceCreatorUrl: body.sourceCreatorUrl,
		sourceTitle: body.sourceTitle,
		sourceNotes: body.sourceNotes,
		sourcePublishedDate: body.sourcePublishedDate
	};
	const cleanMetadata = Object.fromEntries(Object.entries(metadata).filter(([, value]) => value !== undefined));
	const expiresAt = new Date(Date.now() + UPLOAD_SESSION_TTL_MS);

	try {
		const session = await prisma.uploadSessions.create({
			data: {
				uuid: uuidv4(),
				userId: req.user?.id ?? null,
				anonymousTokenHash: sessionToken ? hashSessionToken(sessionToken) : null,
				name: body.name,
				size: String(body.size),
				type: normalizeContentType(body.type),
				chunkSize,
				totalChunks,
				status: 'uploading',
				storage: SETTINGS.useNetworkStorage ? 's3' : 'local',
				albumId: target.albumId,
				albumUuid: (req.headers.albumuuid as string | undefined) ?? null,
				linkIdentifier: (req.headers.albumlink as string | undefined) ?? null,
				metadata: Object.keys(cleanMetadata).length ? JSON.stringify(cleanMetadata) : null,
				expiresAt
			}
		});

		return res.send({
			uuid: session.uuid,
			name: session.name,
			size: body.size,
			type: session.type,
			chunkSize: session.chunkSize,
			totalChunks: session.totalChunks,
			status: session.status,
			expiresAt: session.expiresAt,
			...(sessionToken ? { sessionToken } : {})
		});
	} catch (error) {
		logError(req.log, 'Could not create the upload session', error);
		void res.internalServerError('Could not create the upload session');
	}
};
