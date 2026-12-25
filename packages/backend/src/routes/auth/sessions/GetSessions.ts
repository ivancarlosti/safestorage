import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { listUserSessions } from '@/utils/Session.js';

export const schema = {
	summary: 'List sessions',
	description: 'Lists the active signed-in sessions for the current account',
	tags: ['Auth'],
	response: {
		200: z.object({
			message: responseMessageSchema,
			sessions: z.array(
				z.object({
					id: z.number(),
					ip: z.string().nullable(),
					userAgent: z.string().nullable(),
					current: z.boolean(),
					expiresAt: z.date(),
					lastRotatedAt: z.date().nullable(),
					createdAt: z.date()
				})
			)
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/sessions',
	method: 'get',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Manage sessions from a signed-in browser session');
		return;
	}

	const sessions = await listUserSessions(req.user.id);

	return res.send({
		message: 'Successfully retrieved sessions',
		sessions: sessions.map(session => ({
			...session,
			current: session.id === req.sessionId
		}))
	});
};
