import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithOptionalUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import {
	abortS3Upload,
	deleteS3Object,
	findOwnedUploadSession,
	removeUploadSessionDir
} from '@/utils/UploadSessions.js';

export const schema = {
	summary: 'Cancel upload session',
	description: 'Cancels an in-progress upload session, removing local chunks or aborting the S3 multipart upload.',
	tags: ['Files'],
	params: z.object({ uuid: z.string() }),
	response: {
		200: z.object({ message: responseMessageSchema }),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/upload/sessions/:uuid',
	method: 'delete',
	middlewares: [{ name: 'apiKey' }, { name: 'auth', optional: true }]
};

export const run = async (req: RequestWithOptionalUser, res: FastifyReply) => {
	const { uuid } = req.params as { uuid: string };
	const session = await findOwnedUploadSession(uuid, req);
	if (!session) {
		void res.notFound('Upload session not found');
		return;
	}

	if (session.storage === 's3' && session.s3Path && session.status !== 'completed') {
		if (session.s3UploadId) await abortS3Upload(session.s3Path, session.s3UploadId);
		await deleteS3Object(session.s3Path);
	}

	await removeUploadSessionDir(uuid);
	await prisma.uploadSessions.delete({ where: { id: session.id } });

	return res.send({ message: 'Successfully cancelled the upload session' });
};
