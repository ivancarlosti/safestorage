import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { createApiKeyRecord } from '@/utils/ApiKeys.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';
import { apiKeySchema } from './GetApiKeys.js';

export const schema = {
	summary: 'Create API key',
	description: 'Creates a new named, scoped API key. The plaintext key is only returned once.',
	tags: ['Auth'],
	body: z.object({
		name: z.string().max(255).optional(),
		expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
		permissions: z.array(z.string()).optional()
	}),
	response: {
		200: z.object({
			message: responseMessageSchema,
			apiKey: z.string().describe('The plaintext API key. Store it now: it is never shown again.'),
			item: apiKeySchema
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/apikeys',
	method: 'post',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Manage API keys from a signed-in browser session');
		return;
	}

	const body = (req.body ?? {}) as {
		expiresInDays?: number | null;
		name?: string;
		permissions?: string[];
	};

	const expiresAt =
		body.expiresInDays && body.expiresInDays > 0
			? new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000)
			: null;

	const created = await createApiKeyRecord(req.user.id, {
		name: body.name ?? 'API key',
		permissions: body.permissions,
		expiresAt
	});

	await recordAuditLog({
		action: 'apikey.created',
		request: req,
		targetType: 'apiKey',
		targetUuid: created.uuid,
		metadata: {
			name: created.name,
			permissions: created.permissions,
			expiresAt: created.expiresAt
		}
	});

	return res.send({
		message: 'Successfully created API key',
		apiKey: created.plainText,
		item: {
			uuid: created.uuid,
			name: created.name,
			prefix: created.prefix,
			start: created.start,
			enabled: created.enabled,
			expiresAt: created.expiresAt,
			permissions: created.permissions,
			lastUsedAt: created.lastUsedAt,
			createdAt: created.createdAt,
			editedAt: created.editedAt
		}
	});
};
