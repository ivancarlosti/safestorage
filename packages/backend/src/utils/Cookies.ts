import type { FastifyReply, FastifyRequest } from 'fastify';
import { SETTINGS } from '@/structures/settings.js';

export const SESSION_COOKIE_NAME = 'token';

const isHttpsUrl = (value: string | undefined) => {
	if (!value) return false;
	try {
		return new URL(value).protocol === 'https:';
	} catch {
		return false;
	}
};

export const isSecureRequest = (req?: FastifyRequest) => {
	if (req?.protocol === 'https') return true;
	if (process.env.COOKIE_SECURE === 'true') return true;
	return isHttpsUrl(process.env.PUBLIC_ORIGIN) || isHttpsUrl(SETTINGS.instanceUrl) || isHttpsUrl(SETTINGS.metaDomain);
};

export const sessionCookieOptions = (req?: FastifyRequest) => ({
	httpOnly: true,
	path: '/',
	sameSite: 'lax' as const,
	secure: isSecureRequest(req)
});

export const setSessionCookie = (res: FastifyReply, token: string, expiresAt: Date, req?: FastifyRequest) => {
	res.setCookie(SESSION_COOKIE_NAME, token, {
		...sessionCookieOptions(req),
		expires: expiresAt
	});
};

export const clearSessionCookie = (res: FastifyReply, req?: FastifyRequest) => {
	res.clearCookie(SESSION_COOKIE_NAME, sessionCookieOptions(req));
};

export const getBearerToken = (authorization?: string) => {
	if (!authorization) return null;
	const [scheme, token] = authorization.split(' ');
	if (!token || scheme?.toLowerCase() !== 'bearer') return null;
	return token;
};
