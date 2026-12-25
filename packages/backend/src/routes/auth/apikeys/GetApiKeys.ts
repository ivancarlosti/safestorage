import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { parseKeyPermissions } from '@/utils/ApiKeys.js';

export const apiKeySchema = z.object({
	uuid: z.string(),
	name: z.string(),
	prefix: z.string(),
	start: z.string(),
	enabled: z.boolean(),
	expiresAt: z.date().nullable(),
	permissions: z.array(z.string()),
	lastUsedAt: z.date().nullable(),
	createdAt: z.date(),
	editedAt: z.date().nullable()
});

export const schema = {
	summary: 'List API keys',
	description: 'List the API keys belonging to the current account',
	tags: ['Auth'],
	response: {
		200: z.object({
			message: responseMessageSchema,
			apiKeys: z.array(apiKeySchema)
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/apikeys',
	method: 'get',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Manage API keys from a signed-in browser session');
		return;
	}

	const apiKeys = await prisma.apiKeys.findMany({
		where: { userId: req.user.id },
		select: {
			uuid: true,
			name: true,
			prefix: true,
			start: true,
			enabled: true,
			expiresAt: true,
			permissions: true,
			lastUsedAt: true,
			createdAt: true,
			editedAt: true
		},
		orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
	});

	return res.send({
		message: 'Successfully retrieved API keys',
		apiKeys: apiKeys.map(key => ({
			...key,
			permissions: parseKeyPermissions(key.permissions)
		}))
	});
};
