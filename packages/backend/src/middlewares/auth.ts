import type { FastifyReply, FastifyRequest, HookHandlerDoneFunction } from 'fastify';
import { getBearerToken, setSessionCookie } from '@/utils/Cookies.js';
import { findSessionByToken, rotateSessionToken, shouldRotateSession } from '@/utils/Session.js';

// The route loader passes middleware options as the fourth positional argument.
export default async (
	req: FastifyRequest,
	res: FastifyReply,
	// eslint-disable-next-line unicorn/prefer-options-parameter
	_next?: HookHandlerDoneFunction,
	options?: { optional?: boolean }
) => {
	// Already authenticated by the API key middleware.
	if ((req as any).user && req.headers['x-api-key']) return;

	const bearerToken = getBearerToken(req.headers.authorization);
	const cookieToken = (req as any).cookies?.token as string | undefined;
	const token = bearerToken ?? cookieToken;

	if (!token) {
		if (options?.optional) return;
		void res.unauthorized('No authorization header provided');
		return;
	}

	const session = await findSessionByToken(token);
	if (!session) {
		void res.unauthorized('Invalid or expired session');
		return;
	}

	let activeToken = token;
	if (!bearerToken && cookieToken && shouldRotateSession(session)) {
		const rotated = await rotateSessionToken(session.id);
		activeToken = rotated.token;
		setSessionCookie(res, rotated.token, rotated.expiresAt, req);
	}

	(req as any).user = {
		id: session.user.id,
		uuid: session.user.uuid,
		username: session.user.username,
		roles: session.user.roles,
		apiKey: null,
		passwordEditedAt: session.user.passwordEditedAt,
		authMethod: 'session',
		sessionId: session.id
	};
	(req as any).sessionId = session.id;
	(req as any).sessionToken = activeToken;

	req.log.debug(`Request from user ${session.user.id}`);
};
