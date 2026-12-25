import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';

export const schema = {
	summary: 'Delete API key',
	description: 'Revokes and deletes an API key owned by the current account',
	tags: ['Auth'],
	params: z.object({ uuid: z.string() }),
	response: {
		200: z.object({ message: responseMessageSchema }),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/apikeys/:uuid',
	method: 'delete',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Manage API keys from a signed-in browser session');
		return;
	}

	const { uuid } = req.params as { uuid: string };
	const deleted = await prisma.apiKeys.deleteMany({
		where: { uuid, userId: req.user.id }
	});

	if (!deleted.count) {
		void res.notFound('API key not found');
		return;
	}

	await recordAuditLog({
		action: 'apikey.deleted',
		request: req,
		targetType: 'apiKey',
		targetUuid: uuid
	});

	return res.send({ message: 'Successfully deleted API key' });
};
