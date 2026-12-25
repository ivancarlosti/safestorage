import type { FastifyReply } from 'fastify';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { findActiveApiKey, getRequiredApiKeyScope, hasApiKeyScope, parseKeyPermissions } from '@/utils/ApiKeys.js';

export default async (req: RequestWithUser, res: FastifyReply) => {
	const apiKey = req.headers['x-api-key'] as string | undefined;
	if (!apiKey) return;

	const key = await findActiveApiKey(apiKey);
	if (!key) {
		void res.unauthorized('Invalid authorization');
		return;
	}

	const scopes = parseKeyPermissions(key.permissions);
	const requiredScope = getRequiredApiKeyScope(req.method, req.url);
	if (!hasApiKeyScope(scopes, requiredScope)) {
		void res.forbidden(`This API key is missing the ${requiredScope} scope`);
		return;
	}

	req.user = {
		id: key.user.id,
		uuid: key.user.uuid,
		username: key.user.username,
		roles: key.user.roles,
		apiKey: null,
		passwordEditedAt: key.user.passwordEditedAt,
		authMethod: 'apiKey',
		apiKeyId: key.id
	};

	// Keep last usage reasonably fresh without turning every request into a write.
	if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > 60_000) {
		void (async () => {
			try {
				await prisma.apiKeys.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } });
			} catch {
				// Usage tracking is best effort and must not fail the request.
			}
		})();
	}
};
