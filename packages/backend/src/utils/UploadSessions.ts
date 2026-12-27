import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { AbortMultipartUploadCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import type { FastifyRequest } from 'fastify';
import jetpack from 'fs-jetpack';
import prisma from '@/structures/database.js';
import type { RequestUser } from '@/structures/interfaces.js';
import { SETTINGS } from '@/structures/settings.js';
import { tmpUploadPath } from '@/utils/File.js';
import { log, logError } from '@/utils/Logger.js';

export const UPLOAD_SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const generateSessionToken = () => randomBytes(32).toString('hex');

export const getUploadSessionToken = (req: FastifyRequest) => {
	const token = req.headers['x-upload-session-token'];
	return typeof token === 'string' && token.length ? token : undefined;
};

export const uploadSessionChunkDir = (uuid: string) => path.join(tmpUploadPath, 'sessions', uuid);

export const uploadSessionChunkPath = (uuid: string, index: number) =>
	path.join(uploadSessionChunkDir(uuid), String(index));

export const removeUploadSessionDir = async (uuid: string) => {
	await jetpack.removeAsync(uploadSessionChunkDir(uuid));
};

export const parseSessionMetadata = (metadata: string | null | undefined) => {
	if (!metadata) return {} as Record<string, string | undefined>;
	try {
		const parsed = JSON.parse(metadata) as Record<string, unknown>;
		const output: Record<string, string | undefined> = {};
		for (const key of [
			'sourceUrl',
			'sourceCreator',
			'sourceCreatorUrl',
			'sourceTitle',
			'sourceNotes',
			'sourcePublishedDate'
		]) {
			if (typeof parsed[key] === 'string') output[key] = parsed[key] as string;
		}
		return output;
	} catch {
		return {};
	}
};

export const findOwnedUploadSession = async (uuid: string, req: FastifyRequest & { user?: RequestUser }) => {
	const session = await prisma.uploadSessions.findUnique({ where: { uuid } });
	if (!session) return null;

	if (session.userId !== null) {
		if (!req.user || req.user.id !== session.userId) return null;
		return session;
	}

	const token = getUploadSessionToken(req);
	if (!token || !session.anonymousTokenHash) return null;
	if (hashSessionToken(token) !== session.anonymousTokenHash) return null;

	return session;
};

export const abortS3Upload = async (key: string, uploadId: string) => {
	try {
		const { createS3Client } = await import('@/structures/s3.js');
		await createS3Client().send(
			new AbortMultipartUploadCommand({
				Bucket: SETTINGS.S3Bucket,
				Key: key,
				UploadId: uploadId
			})
		);
	} catch (error) {
		logError(log, `Could not abort the S3 multipart upload ${uploadId}`, error);
	}
};

export const deleteS3Object = async (key: string) => {
	try {
		const { createS3Client } = await import('@/structures/s3.js');
		await createS3Client().send(
			new DeleteObjectCommand({
				Bucket: SETTINGS.S3Bucket,
				Key: key
			})
		);
	} catch {
		// Best effort cleanup only.
	}
};

export const cleanupExpiredUploadSessions = async () => {
	const expired = await prisma.uploadSessions.findMany({
		where: { expiresAt: { lte: new Date() } },
		take: 200,
		select: {
			uuid: true,
			storage: true,
			s3Path: true,
			s3UploadId: true,
			status: true
		}
	});

	for (const session of expired) {
		if (session.storage === 's3' && session.s3UploadId && session.s3Path && session.status !== 'completed') {
			await abortS3Upload(session.s3Path, session.s3UploadId);

			await deleteS3Object(session.s3Path);
		}

		await removeUploadSessionDir(session.uuid);
	}

	if (expired.length) {
		await prisma.uploadSessions.deleteMany({
			where: { uuid: { in: expired.map(session => session.uuid) } }
		});
	}
};
