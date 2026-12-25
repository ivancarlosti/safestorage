import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { isKeycloakMethod } from '@/structures/auth.js';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';
import { deleteOtherUserSessions } from '@/utils/Session.js';
import { decryptSecret, verifyAndConsumeRecoveryCode, verifyTotpCode } from '@/utils/TwoFactor.js';

export const schema = {
	summary: 'Disable two-factor',
	description: 'Disables local two-factor authentication after verifying a current code or recovery code',
	tags: ['Auth'],
	body: z.object({ code: z.string() }),
	response: {
		200: z.object({ message: responseMessageSchema }),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/two-factor/disable',
	method: 'post',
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

	const { code } = req.body as { code: string };
	const record = await prisma.twoFactor.findUnique({ where: { userId: req.user.id } });
	if (!record?.enabled) {
		void res.badRequest('Two-factor authentication is not enabled');
		return;
	}

	let verified = false;
	try {
		const secret = decryptSecret(record.encryptedSecret);
		const step = verifyTotpCode(secret, code);
		verified = step !== null;
	} catch {
		verified = false;
	}

	if (!verified) {
		const hashes = JSON.parse(record.recoveryHashes || '[]') as string[];
		verified = Boolean(verifyAndConsumeRecoveryCode(hashes, code));
	}

	if (!verified) {
		void res.badRequest('Invalid two-factor or recovery code');
		return;
	}

	await prisma.twoFactor.delete({ where: { userId: req.user.id } });
	await deleteOtherUserSessions(req.user.id, req.sessionId);

	await recordAuditLog({
		action: '2fa.disabled',
		request: req,
		targetType: 'user',
		targetUuid: req.user.uuid
	});

	return res.send({ message: 'Two-factor authentication disabled' });
};
