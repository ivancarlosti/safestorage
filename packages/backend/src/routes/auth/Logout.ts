import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';
import { clearSessionCookie, getBearerToken } from '@/utils/Cookies.js';
import { deleteSessionByToken, findSessionByToken } from '@/utils/Session.js';

export const schema = {
	summary: 'Logout',
	description: 'Ends the current browser session and clears the session cookie',
	tags: ['Auth'],
	response: {
		200: z.object({ message: responseMessageSchema }),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/logout',
	method: 'post'
};

export const run = async (req: FastifyRequest, res: FastifyReply) => {
	const token = getBearerToken(req.headers.authorization) ?? ((req as any).cookies?.token as string | undefined);

	if (token) {
		const session = await findSessionByToken(token);
		await deleteSessionByToken(token);
		if (session) {
			await recordAuditLog({
				action: 'auth.logout',
				request: req,
				actor: { userId: session.user.id, authMethod: 'session' },
				targetType: 'session',
				targetUuid: session.uuid
			});
		}
	}

	clearSessionCookie(res, req);
	return res.send({ message: 'Successfully logged out.' });
};
