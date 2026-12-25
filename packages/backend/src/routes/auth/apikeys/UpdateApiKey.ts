import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { normalizeScopes, parseKeyPermissions, serializeKeyPermissions } from '@/utils/ApiKeys.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';
import { apiKeySchema } from './GetApiKeys.js';

export const schema = {
	summary: 'Update API key',
	description: 'Edits a named API key owned by the current account',
	tags: ['Auth'],
	params: z.object({ uuid: z.string() }),
	body: z.object({
		name: z.string().max(255).optional(),
		enabled: z.boolean().optional(),
		expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
		permissions: z.array(z.string()).optional()
	}),
	response: {
		200: z.object({
			message: responseMessageSchema,
			item: apiKeySchema
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/auth/apikeys/:uuid/edit',
	method: 'post',
	middlewares: ['auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	if (req.user.authMethod !== 'session') {
		void res.forbidden('Manage API keys from a signed-in browser session');
		return;
	}

	const { uuid } = req.params as { uuid: string };
	const body = (req.body ?? {}) as {
		enabled?: boolean;
		expiresInDays?: number | null;
		name?: string;
		permissions?: string[];
	};

	const existing = await prisma.apiKeys.findFirst({
		where: { uuid, userId: req.user.id }
	});
	if (!existing) {
		void res.notFound('API key not found');
		return;
	}

	const data: Record<string, unknown> = {};
	if (body.name !== undefined) data.name = body.name.trim().slice(0, 255);
	if (body.enabled !== undefined) data.enabled = body.enabled;
	if (body.permissions !== undefined) data.permissions = serializeKeyPermissions(normalizeScopes(body.permissions));
	if (body.expiresInDays !== undefined) {
		data.expiresAt =
			body.expiresInDays && body.expiresInDays > 0
				? new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000)
				: null;
	}
	if (Object.keys(data).length === 0) {
		void res.badRequest('No fields to update');
		return;
	}
	data.editedAt = new Date();

	const item = await prisma.apiKeys.update({
		where: { uuid },
		data,
		select: {
			uuid: true,
			name: true,
			prefix: true,
			start: true,
			enabled: true,
			expiresAt: true,
			permissions: true,
			lastUsedAt: true,
			createdAt: true,
			editedAt: true
		}
	});

	await recordAuditLog({
		action: 'apikey.updated',
		request: req,
		targetType: 'apiKey',
		targetUuid: uuid,
		metadata: {
			enabled: body.enabled,
			permissions: body.permissions ? normalizeScopes(body.permissions) : undefined
		}
	});

	return res.send({
		message: 'Successfully updated API key',
		item: { ...item, permissions: parseKeyPermissions(item.permissions) }
	});
};
