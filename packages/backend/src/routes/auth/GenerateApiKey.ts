import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { requestUserSchema } from '@/structures/schemas/RequestUser.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { createApiKeyRecord } from '@/utils/ApiKeys.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';

export const schema = {
	summary: 'Generate API key',
	description: 'Deprecated: regenerates a single default API key. Use /auth/apikeys for scoped keys.',
	tags: ['Auth'],
	response: {
		200: z.object({
			message: responseMessageSchema,
			apiKey: requestUserSchema.shape.apiKey
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/apikey/change',
	method: 'post',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Use a signed-in browser session to manage API keys');
		return;
	}

	await prisma.apiKeys.deleteMany({ where: { userId: req.user.id } });
	const created = await createApiKeyRecord(req.user.id, {
		name: 'Default key',
		permissions: ['*']
	});

	await recordAuditLog({
		action: 'apikey.created',
		request: req,
		targetType: 'apiKey',
		targetUuid: created.uuid,
		metadata: { name: created.name, regenerated: true }
	});

	return res.send({
		message: 'Successfully created new api key',
		apiKey: created.plainText
	});
};
