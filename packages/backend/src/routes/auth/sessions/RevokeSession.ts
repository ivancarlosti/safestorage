import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';
import { clearSessionCookie } from '@/utils/Cookies.js';
import { deleteSessionById } from '@/utils/Session.js';

export const schema = {
	summary: 'Revoke session',
	description: 'Revokes one of the current account sessions',
	tags: ['Auth'],
	params: z.object({ id: z.coerce.number().int().positive() }),
	response: {
		200: z.object({ message: responseMessageSchema }),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/sessions/:id',
	method: 'delete',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Manage sessions from a signed-in browser session');
		return;
	}

	const { id } = req.params as { id: number };
	const deleted = await deleteSessionById(id, req.user.id);
	if (!deleted) {
		void res.notFound('Session not found');
		return;
	}

	await recordAuditLog({
		action: 'session.revoked',
		request: req,
		targetType: 'session',
		targetUuid: String(id)
	});

	if (req.sessionId === id) clearSessionCookie(res, req);

	return res.send({ message: 'Successfully revoked session' });
};
