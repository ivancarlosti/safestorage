import type { FastifyReply } from 'fastify';
import QRCode from 'qrcode';
import { z } from 'zod';
import { isKeycloakMethod } from '@/structures/auth.js';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';
import { encryptSecret, generateTotpSecret, getTotpUri } from '@/utils/TwoFactor.js';

const SETUP_TTL_MS = 10 * 60 * 1000;

export const schema = {
	summary: 'Setup two-factor',
	description: 'Starts setting up an authenticator app for the current account',
	tags: ['Auth'],
	response: {
		200: z.object({
			message: responseMessageSchema,
			secret: z.string(),
			otpauthUri: z.string(),
			qrCode: z.string()
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/two-factor/setup',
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

	const existing = await prisma.twoFactor.findUnique({ where: { userId: req.user.id } });
	if (existing?.enabled) {
		void res.conflict('Two-factor authentication is already enabled');
		return;
	}

	const secret = generateTotpSecret();
	const otpauthUri = getTotpUri(secret, req.user.username);
	const qrCode = await QRCode.toDataURL(otpauthUri, { margin: 1, width: 256 });
	const now = new Date();

	await prisma.twoFactor.upsert({
		where: { userId: req.user.id },
		create: {
			userId: req.user.id,
			encryptedSecret: encryptSecret(secret),
			recoveryHashes: '[]',
			enabled: false,
			setupExpiresAt: new Date(now.getTime() + SETUP_TTL_MS),
			createdAt: now
		},
		update: {
			encryptedSecret: encryptSecret(secret),
			recoveryHashes: '[]',
			enabled: false,
			lastUsedStep: null,
			setupExpiresAt: new Date(now.getTime() + SETUP_TTL_MS)
		}
	});

	await recordAuditLog({
		action: '2fa.setup_started',
		request: req,
		targetType: 'user',
		targetUuid: req.user.uuid
	});

	return res.send({
		message: 'Scan the QR code with your authenticator app, then confirm with a code',
		secret,
		otpauthUri,
		qrCode
	});
};
