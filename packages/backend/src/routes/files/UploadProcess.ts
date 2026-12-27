import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { SETTINGS } from '@/structures/settings.js';
import { getAnonymousUploadMaxSize } from '@/utils/AnonymousUploadLimiter.js';
import { storeFileToDb, constructFilePublicLink, checkFileHashOnDB, deleteTmpFile } from '@/utils/File.js';
import { logError } from '@/utils/Logger.js';
import { fetchNetworkStorageFile, getNetworkStorageTmpPath, isValidFileIdentifier } from '@/utils/NetworkStorage.js';
import { generateThumbnails, imageExtensions, videoExtensions } from '@/utils/Thumbnails.js';
import { normalizeContentType, sendUploadTargetError, validateUploadTarget } from '@/utils/UploadHelpers.js';
import { notifyUpload } from '@/utils/UploadNotifications.js';
import { findOwnedUploadSession, parseSessionMetadata } from '@/utils/UploadSessions.js';
import { getHost } from '@/utils/Util.js';

export const schema = {
	summary: 'Process uploaded file',
	description: 'Processes an uploaded file',
	tags: ['Files'],
	headers: z.object({
		albumuuid: z.string().optional().describe('The uuid of the album.'),
		albumlink: z.string().optional().describe('The identifier of the album link the file is uploaded through.')
	}),
	/*
		No `.required()` on this object: it would also turn the optional
		`sourceUrl` into a required field, and the frontend only sends it for
		files that come from a URL. `identifier`, `name` and `type` stay required
		because they are not `.optional()`.
	*/
	body: z.object({
		identifier: z.string().describe('The identifier of the file.'),
		name: z.string().describe('The name of the file.'),
		type: z
			.string()
			.optional()
			.describe('The type of the file. Defaults to application/octet-stream when it is missing.'),
		sourceUrl: z.string().optional().describe('The source URL of the file.'),
		sourceCreator: z.string().optional(),
		sourceCreatorUrl: z.string().optional(),
		sourceTitle: z.string().optional(),
		sourceNotes: z.string().optional(),
		sourcePublishedDate: z.string().optional(),
		sessionUuid: z.string().optional()
	}),
	response: {
		200: z.object({
			name: z.string().describe('The name of the file.'),
			uuid: z.string().describe('The uuid of the file.'),
			url: z.string().describe('The URL of the file.')
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/upload/process',
	method: 'post',
	middlewares: [
		{
			name: 'apiKey'
		},
		{
			name: 'auth',
			optional: true
		}
	]
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (!SETTINGS.useNetworkStorage) return res.internalServerError('Network storage is not enabled');

	const {
		identifier,
		name,
		type,
		sourceUrl,
		sourceCreator,
		sourceCreatorUrl,
		sourceTitle,
		sourceNotes,
		sourcePublishedDate,
		sessionUuid
	} = req.body as {
		identifier: string;
		name: string;
		sessionUuid?: string;
		sourceCreator?: string;
		sourceCreatorUrl?: string;
		sourceNotes?: string;
		sourcePublishedDate?: string;
		sourceTitle?: string;
		sourceUrl?: string;
		type?: string;
	};
	if (!identifier || !name) return res.badRequest('Missing file identifier');
	if (!isValidFileIdentifier(identifier)) return res.badRequest('Invalid file identifier');

	let session = sessionUuid ? await findOwnedUploadSession(sessionUuid, req) : null;
	if (sessionUuid) {
		if (!session) return res.notFound('Upload session not found');
		if (session.storage !== 's3' || session.s3Path !== identifier) {
			return res.badRequest('The upload session does not match this file');
		}
		if (session.status === 'completed' || session.status === 'cancelled' || session.status === 'failed') {
			return res.conflict('The upload session can no longer be processed');
		}
		if (session.expiresAt.getTime() <= Date.now()) return res.notFound('Upload session expired');
	} else {
		// Older clients do not send the session id: match the pending S3 session
		// created by /upload so it is closed and never cleaned up as an orphan.
		session = await prisma.uploadSessions.findFirst({
			where: {
				storage: 's3',
				s3Path: identifier,
				status: { in: ['uploading', 'uploaded'] },
				...(req.user ? { userId: req.user.id } : { userId: null })
			},
			orderBy: { createdAt: 'desc' }
		});
	}

	const { createS3Client } = await import('@/structures/s3.js');
	const S3Client = createS3Client();

	const validation = await validateUploadTarget({
		albumUuid: (session?.albumUuid ?? req.headers.albumuuid) as string | undefined,
		linkIdentifier: (session?.linkIdentifier ?? req.headers.albumlink) as string | undefined,
		user: req.user
	});

	if ('error' in validation) {
		sendUploadTargetError(res, validation);
		return;
	}

	const { target } = validation;
	const anonymous = !req.user || target.type === 'link';
	const maxSize = anonymous ? getAnonymousUploadMaxSize() : SETTINGS.maxSize;

	const newPath = getNetworkStorageTmpPath(identifier);

	let fileSize = 0;
	let hash = '';

	try {
		const command = new HeadObjectCommand({
			Bucket: SETTINGS.S3Bucket,
			Key: identifier
		});

		const response = await S3Client.send(command);
		fileSize = response.ContentLength ?? 0;
		hash = response.ETag?.replace(/"/g, '') ?? '';
	} catch (error) {
		logError(req.log, 'Failed to fetch the file from the network storage', error);
		return res.internalServerError('Failed to fetch file');
	}

	if (session && Number(session.size) !== fileSize) {
		await S3Client.send(new DeleteObjectCommand({ Bucket: SETTINGS.S3Bucket, Key: identifier }));
		await prisma.uploadSessions
			.update({ where: { id: session.id }, data: { status: 'failed' } })
			.catch(() => undefined);
		return res.badRequest('The uploaded file size does not match the upload session');
	}

	const extension = path.extname(identifier);

	if (SETTINGS.blockedExtensions.includes(extension.toLowerCase())) {
		const command = new DeleteObjectCommand({
			Bucket: SETTINGS.S3Bucket,
			Key: identifier
		});

		await S3Client.send(command);
		if (session) {
			await prisma.uploadSessions.update({ where: { id: session.id }, data: { status: 'failed' } });
		}
		return res.badRequest('File type is not allowed.');
	}

	if (fileSize > maxSize) {
		const command = new DeleteObjectCommand({
			Bucket: SETTINGS.S3Bucket,
			Key: identifier
		});

		await S3Client.send(command);
		if (session) {
			await prisma.uploadSessions.update({ where: { id: session.id }, data: { status: 'failed' } });
		}
		return res.payloadTooLarge('File is too big');
	}

	const sessionMeta = parseSessionMetadata(session?.metadata);

	const file = {
		name: identifier,
		extension,
		path: newPath,
		original: name,
		type: normalizeContentType(type),
		size: String(fileSize),
		hash,
		ip: req.ip,
		isS3: true,
		isWatched: false,
		sourceUrl: sourceUrl ?? sessionMeta.sourceUrl,
		sourceCreator: sourceCreator ?? sessionMeta.sourceCreator,
		sourceCreatorUrl: sourceCreatorUrl ?? sessionMeta.sourceCreatorUrl,
		sourceTitle: sourceTitle ?? sessionMeta.sourceTitle,
		sourceNotes: sourceNotes ?? sessionMeta.sourceNotes,
		sourcePublishedDate: sourcePublishedDate ?? sessionMeta.sourcePublishedDate
	};

	let uploadedFile;
	const fileOnDb = target.type === 'link' ? null : await checkFileHashOnDB(req.user, file);
	if (fileOnDb?.repeated) {
		uploadedFile = fileOnDb.file;
		await deleteTmpFile(newPath);

		const command = new DeleteObjectCommand({
			Bucket: SETTINGS.S3Bucket,
			Key: identifier
		});

		await S3Client.send(command);
	} else {
		// Store file in database
		const savedFile = await storeFileToDb(
			target.type === 'link' ? undefined : req.user ? req.user : undefined,
			file,
			target.albumId ? target.albumId : undefined
		);

		uploadedFile = savedFile.file;

		// Generate thumbnails
		const needsThumbnails = [...imageExtensions, ...videoExtensions].includes(extension);
		const maxFileSizeForThumbnails = 100 * 1024 * 1024; // 100Mb

		if (needsThumbnails && fileSize <= maxFileSizeForThumbnails) {
			fetchNetworkStorageFile(identifier)
				// eslint-disable-next-line promise/prefer-await-to-then
				.then(async res => {
					if (!res.body) throw new Error('Failed to fetch file');

					// @ts-expect-error wrong types
					await finished(Readable.fromWeb(res.body).pipe(fs.createWriteStream(newPath)));
				})
				// eslint-disable-next-line promise/prefer-await-to-then
				.then(() => {
					void generateThumbnails({ filename: savedFile.file.name, tmp: true });
				})
				// eslint-disable-next-line promise/prefer-await-to-callbacks, promise/prefer-await-to-then
				.catch(error => {
					logError(req.log, 'Failed to store the uploaded file from the network storage', error);
					void deleteTmpFile(newPath);
				});
		}
	}

	const linkData = constructFilePublicLink({
		req,
		fileName: uploadedFile.name,
		uuid: uploadedFile.uuid,
		isS3: true
	});
	// Construct public link
	const fileWithLink = {
		...uploadedFile,
		...linkData
	};

	if (session) {
		await prisma.uploadSessions.update({
			where: { id: session.id },
			data: { status: 'completed', result: JSON.stringify(fileWithLink) }
		});
	}

	await res.code(200).send(fileWithLink);

	/*
	Sent after the response on purpose: notifications are best-effort and must
	never delay or fail an upload.
*/
	void notifyUpload({
		file: uploadedFile,
		links: linkData,
		origin: (req.headers.origin as string | undefined) ?? getHost(req),
		target,
		uploader: req.user?.username
	});
};
