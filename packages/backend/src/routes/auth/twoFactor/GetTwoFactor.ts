import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { isKeycloakMethod } from '@/structures/auth.js';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';

export const schema = {
	summary: 'Two-factor status',
	description: 'Returns whether local TOTP two-factor authentication is enabled for the account',
	tags: ['Auth'],
	response: {
		200: z.object({
			message: responseMessageSchema,
			enabled: z.boolean()
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/two-factor',
	method: 'get',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (isKeycloakMethod) {
		void res.forbidden('Two-factor authentication is managed by the configured single sign-on provider');
		return;
	}
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Manage two-factor authentication from a signed-in browser session');
		return;
	}

	const record = await prisma.twoFactor.findUnique({
		where: { userId: req.user.id },
		select: { enabled: true }
	});

	return res.send({
		message: 'Successfully retrieved two-factor status',
		enabled: Boolean(record?.enabled)
	});
};
