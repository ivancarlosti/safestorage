import { access } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { SETTINGS } from '@/structures/settings.js';
import { uploadPath } from '@/utils/File.js';
import { createPresignedDownloadUrl } from '@/utils/NetworkStorage.js';
import { getFileThumbnail } from '@/utils/Thumbnails.js';
import { getHost } from '@/utils/Util.js';

export const schema = {
	summary: 'File video preview',
	description: 'Serves the short WebM preview for a video, including previews stored in a private S3 bucket.',
	tags: ['Files'],
	params: z.object({ uuid: z.string() }),
	response: {
		200: z.any(),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/file/:uuid/preview',
	method: 'get'
};

export const run = async (req: FastifyRequest, res: FastifyReply) => {
	const { uuid } = req.params as { uuid: string };
	const file = await prisma.files.findFirst({ where: { uuid }, select: { name: true, isS3: true } });
	if (!file) {
		void res.notFound('The file could not be found');
		return;
	}

	const preview = getFileThumbnail(file.name)?.preview;
	if (!preview) {
		void res.notFound('This file has no video preview');
		return;
	}

	if (file.isS3 && SETTINGS.S3StoreThumbnails) {
		if (SETTINGS.S3Private) {
			return res.redirect(await createPresignedDownloadUrl(`thumbnails/preview/${preview}`, { expiresIn: 3600 }));
		}
		const base = (SETTINGS.S3PublicUrl || SETTINGS.S3Endpoint).replace(/\/+$/, '');
		return res.redirect(`${base}/thumbnails/preview/${preview}`);
	}

	const localPath = path.join(uploadPath, 'thumbs', 'preview', preview);
	try {
		await access(localPath);
	} catch {
		void res.notFound('Video preview not found');
		return;
	}
	const host = SETTINGS.serveUploadsFrom ? SETTINGS.serveUploadsFrom : getHost(req);
	return res.redirect(`${host}/thumbs/preview/${preview}`);
};
