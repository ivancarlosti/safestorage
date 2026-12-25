import bcrypt from 'bcryptjs';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isAccountMethod, isKeycloakMethod, normalizeEmail, verifyAccountPassword } from '@/structures/auth.js';
import prisma from '@/structures/database.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { requestUserSchema } from '@/structures/schemas/RequestUser.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { verifyAltchaPayload } from '@/utils/Altcha.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';
import { getAuthThrottleRemainingMs, recordAuthFailure, clearAuthFailures } from '@/utils/AuthThrottle.js';
import { setSessionCookie } from '@/utils/Cookies.js';
import { createSession } from '@/utils/Session.js';
import {
	createTwoFactorToken,
	decryptSecret,
	verifyAndConsumeRecoveryCode,
	verifyTotpCode,
	verifyTwoFactorToken
} from '@/utils/TwoFactor.js';

export const schema = {
	summary: 'Login',
	description: 'Login to an existing account with the email and password of the user',
	tags: ['Auth'],
	headers: z.object({
		invite: z.string().optional().describe('The invite code to use.')
	}),
	body: z.object({
		email: z.string().optional().describe('The email of the user.'),
		username: z.string().optional().describe('Deprecated alias of `email`.'),
		password: z.string().describe('The password of the user.'),
		altcha: z.string().optional().describe('The base64 ALTCHA payload when the challenge is enabled.'),
		code: z
			.string()
			.optional()
			.describe('The authenticator or recovery code when two-factor authentication is enabled.'),
		twoFactorToken: z
			.string()
			.optional()
			.describe('The short-lived token returned by the password step of a two-factor login.')
	}),
	response: {
		200: z.object({
			message: responseMessageSchema,
			user: requestUserSchema.optional(),
			token: z.string().optional().describe('The opaque session token.'),
			expiresAt: z.number().optional(),
			twoFactorRequired: z.boolean().optional(),
			twoFactorToken: z.string().optional()
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/login',
	method: 'post',
	options: {
		rateLimit: {
			max: 10, // Ten requests
			timeWindow: 1000 * 60 // Per minute
		}
	}
};

const failLogin = async (
	req: FastifyRequest,
	res: FastifyReply,
	keys: string[],
	message: string,
	options: { status?: number; targetUuid?: string } = {}
) => {
	recordAuthFailure(keys);
	await recordAuditLog({
		action: 'auth.login_failed',
		request: req,
		actor: { authMethod: 'password' },
		targetType: 'user',
		...(options.targetUuid ? { targetUuid: options.targetUuid } : {}),
		metadata: { reason: message }
	});
	return res.status(options.status ?? 401).send({ message });
};

export const run = async (req: FastifyRequest, res: FastifyReply) => {
	if (isKeycloakMethod) {
		void res.forbidden(
			'The password login is disabled on this instance, use the configured single sign-on provider'
		);
		return;
	}

	const body = req.body as {
		altcha?: string;
		code?: string;
		email?: string;
		password?: string;
		twoFactorToken?: string;
		username?: string;
	};
	const email = normalizeEmail(body.email ?? body.username ?? '');
	const { password, code, altcha, twoFactorToken } = body;

	if (!email || !password) {
		void res.unauthorized('No username or password provided');
		return;
	}

	const throttleKeys = [`login:${req.ip}`, `login:${req.ip}:${email}`];
	const remaining = getAuthThrottleRemainingMs(throttleKeys);
	if (remaining > 0) {
		void res
			.code(429)
			.header('Retry-After', String(Math.ceil(remaining / 1000)))
			.send({ message: 'Too many failed login attempts, please try again later' });
		return;
	}

	const user = await prisma.users.findFirst({
		where: {
			username: email
		},
		include: {
			roles: {
				select: {
					name: true
				}
			},
			twoFactor: true
		}
	});

	// A valid 2FA continuation token replaces the consumed ALTCHA challenge.
	const hasValidContinuation = Boolean(user && verifyTwoFactorToken(twoFactorToken, user.id));
	if (!hasValidContinuation && !(await verifyAltchaPayload(altcha))) {
		void res.badRequest('The ALTCHA challenge is missing or invalid');
		return;
	}

	if (!user) {
		void failLogin(req, res, throttleKeys, 'Wrong Username or Password');
		return;
	}

	const comparePassword = await bcrypt.compare(password, user.password);

	/*
		The password stored in the database is the one the UI can rotate, but the
		value from `ACCOUNT_PASSWORD` keeps working as a recovery credential for
		the accounts the deployment declares in its environment.
	*/
	const environmentPassword =
		!comparePassword && isAccountMethod ? await verifyAccountPassword(email, password) : false;

	if (!comparePassword && !environmentPassword) {
		void failLogin(req, res, throttleKeys, 'Wrong Username or Password', { targetUuid: user.uuid });
		return;
	}

	if (!user.enabled) {
		void res.forbidden('User is disabled');
		return;
	}

	if (user.twoFactor?.enabled) {
		if (!code) {
			return res.send({
				message: 'Two-factor authentication required',
				twoFactorRequired: true,
				twoFactorToken: createTwoFactorToken(user.id)
			});
		}

		if (!verifyTwoFactorToken(twoFactorToken, user.id)) {
			void res.badRequest('The two-factor login request expired, please sign in again');
			return;
		}

		const twoFactorKeys = [`2fa:${req.ip}:${user.id}`, ...throttleKeys];
		const twoFactorRemaining = getAuthThrottleRemainingMs(twoFactorKeys);
		if (twoFactorRemaining > 0) {
			void res
				.code(429)
				.header('Retry-After', String(Math.ceil(twoFactorRemaining / 1000)))
				.send({ message: 'Too many verification attempts, please try again later' });
			return;
		}

		let verified = false;
		try {
			const secret = decryptSecret(user.twoFactor.encryptedSecret);
			const step = verifyTotpCode(secret, code);
			if (step !== null && step > (user.twoFactor.lastUsedStep ?? -1)) {
				await prisma.twoFactor.update({
					where: { userId: user.id },
					data: { lastUsedStep: step }
				});
				verified = true;
			}
		} catch {
			verified = false;
		}

		if (!verified) {
			const recoveryHashes = JSON.parse(user.twoFactor.recoveryHashes || '[]') as string[];
			const nextHashes = verifyAndConsumeRecoveryCode(recoveryHashes, code);
			if (nextHashes) {
				await prisma.twoFactor.update({
					where: { userId: user.id },
					data: {
						recoveryHashes: JSON.stringify(nextHashes),
						// A recovery code is just as valid as a TOTP step.
						lastUsedStep: null
					}
				});
				verified = true;
			}
		}

		if (!verified) {
			void failLogin(req, res, twoFactorKeys, 'Invalid two-factor code', { targetUuid: user.uuid });
			return;
		}
	}

	clearAuthFailures([...throttleKeys, `2fa:${req.ip}:${user.id}`]);

	const session = await createSession({
		userId: user.id,
		ip: req.ip,
		userAgent: req.headers['user-agent'] ?? null
	});

	setSessionCookie(res, session.token, session.expiresAt, req);

	await recordAuditLog({
		action: 'auth.login',
		request: req,
		actor: { userId: user.id, authMethod: 'password' },
		targetType: 'user',
		targetUuid: user.uuid,
		metadata: { twoFactor: Boolean(user.twoFactor?.enabled) }
	});

	const response = {
		message: 'Successfully logged in.',
		user: {
			id: user.id,
			uuid: user.uuid,
			username: user.username,
			roles: user.roles,
			apiKey: null,
			passwordEditedAt: user.passwordEditedAt
		},
		token: session.token,
		expiresAt: session.expiresAt.getTime()
	};

	return res.send(response);
};
