import { createReadStream } from 'node:fs';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { SETTINGS } from '@/structures/settings.js';
import { constructFilePublicLink, uploadPath } from '@/utils/File.js';
import { createPresignedDownloadUrl } from '@/utils/NetworkStorage.js';
import { applyUploadSecurityHeaders } from '@/utils/UploadSecurity.js';

export const schema = {
	summary: 'Raw file',
	description: 'Serves or redirects to the inline media for a file, including private S3 buckets.',
	tags: ['Files'],
	params: z.object({ uuid: z.string() }),
	response: {
		200: z.any(),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/file/:uuid/raw',
	method: 'get'
};

export const run = async (req: FastifyRequest, res: FastifyReply) => {
	const { uuid } = req.params as { uuid: string };
	const file = await prisma.files.findFirst({
		where: { uuid },
		select: {
			name: true,
			original: true,
			type: true,
			isS3: true,
			isWatched: true,
			quarantine: true,
			quarantineFile: { select: { name: true } }
		}
	});

	if (!file) {
		void res.notFound('The file could not be found');
		return;
	}

	if (file.isS3) {
		if (SETTINGS.S3Private) {
			const key = file.quarantine ? `quarantine/${file.quarantineFile?.name ?? file.name}` : file.name;
			const url = await createPresignedDownloadUrl(key, {
				attachmentName: file.original,
				inline: true
			});
			return res.redirect(url);
		}

		const link = constructFilePublicLink({
			req,
			fileName: file.quarantine ? (file.quarantineFile?.name ?? file.name) : file.name,
			quarantine: file.quarantine,
			isS3: true
		});
		return res.redirect(link.url);
	}

	const filePath = path.join(
		uploadPath,
		file.quarantine ? 'quarantine' : file.isWatched ? 'live' : '',
		file.quarantine ? (file.quarantineFile?.name ?? file.name) : file.name
	);
	// This route streams the upload from the application origin, so it needs the
	// same sandbox headers as /app/uploads and the dev static server. Apply them
	// unconditionally in the handler: the router may decode an encoded path such
	// as /api/%66ile/<uuid>/raw before reaching here.
	applyUploadSecurityHeaders(res);
	return res.header('content-type', file.type || 'application/octet-stream').send(createReadStream(filePath));
};
