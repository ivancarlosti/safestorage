import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';
import { deleteOtherUserSessions } from '@/utils/Session.js';

export const schema = {
	summary: 'Revoke other sessions',
	description: 'Revokes every session of the current account except the current one',
	tags: ['Auth'],
	response: {
		200: z.object({ message: responseMessageSchema }),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/sessions/revoke-others',
	method: 'post',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Manage sessions from a signed-in browser session');
		return;
	}

	await deleteOtherUserSessions(req.user.id, req.sessionId);

	await recordAuditLog({
		action: 'session.revoked_others',
		request: req,
		targetType: 'user',
		targetUuid: req.user.uuid
	});

	return res.send({ message: 'Successfully revoked other sessions' });
};
