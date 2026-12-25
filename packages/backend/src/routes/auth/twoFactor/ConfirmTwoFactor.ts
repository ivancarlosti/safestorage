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
import { decryptSecret, generateRecoveryCodes, hashRecoveryCode, verifyTotpCode } from '@/utils/TwoFactor.js';

export const schema = {
	summary: 'Confirm two-factor setup',
	description: 'Confirms the authenticator code and enables two-factor authentication',
	tags: ['Auth'],
	body: z.object({ code: z.string() }),
	response: {
		200: z.object({
			message: responseMessageSchema,
			recoveryCodes: z.array(z.string())
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/two-factor/confirm',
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
	if (!record || record.enabled) {
		void res.badRequest('There is no pending two-factor setup');
		return;
	}
	if (!record.setupExpiresAt || record.setupExpiresAt.getTime() < Date.now()) {
		void res.badRequest('The two-factor setup has expired, start it again');
		return;
	}

	let step: number | null = null;
	try {
		step = verifyTotpCode(decryptSecret(record.encryptedSecret), code);
	} catch {
		step = null;
	}
	if (step === null) {
		void res.badRequest('Invalid authenticator code');
		return;
	}

	const recoveryCodes = generateRecoveryCodes();
	const recoveryHashes = recoveryCodes.map(hashRecoveryCode);

	await prisma.twoFactor.update({
		where: { userId: req.user.id },
		data: {
			enabled: true,
			recoveryHashes: JSON.stringify(recoveryHashes),
			lastUsedStep: step,
			setupExpiresAt: null
		}
	});

	await deleteOtherUserSessions(req.user.id, req.sessionId);

	await recordAuditLog({
		action: '2fa.enabled',
		request: req,
		targetType: 'user',
		targetUuid: req.user.uuid
	});

	return res.send({
		message: 'Two-factor authentication enabled. Store these recovery codes safely; they are shown once.',
		recoveryCodes
	});
};
