import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client.js';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { queryLimitSchema } from '@/structures/schemas/QueryLimit.js';
import { queryPageSchema } from '@/structures/schemas/QueryPage.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';

export const schema = {
	summary: 'List audit logs',
	description: 'Returns the administrative and security audit trail',
	tags: ['Admin'],
	query: z.object({
		page: queryPageSchema,
		limit: queryLimitSchema,
		action: z.string().optional(),
		search: z.string().optional()
	}),
	response: {
		200: z.object({
			message: responseMessageSchema,
			count: z.number(),
			logs: z.array(
				z.object({
					id: z.number(),
					uuid: z.string(),
					action: z.string(),
					actorAuthMethod: z.string(),
					actorUserId: z.number().nullable(),
					actorApiKeyId: z.number().nullable(),
					targetType: z.string().nullable(),
					targetUuid: z.string().nullable(),
					metadata: z.unknown().nullable(),
					requestIp: z.string().nullable(),
					userAgent: z.string().nullable(),
					createdAt: z.date(),
					actor: z.object({ uuid: z.string(), username: z.string() }).nullable().optional(),
					apiKey: z.object({ uuid: z.string(), name: z.string(), start: z.string() }).nullable().optional()
				})
			)
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/audit-logs',
	method: 'get',
	middlewares: ['apiKey', 'auth', 'admin']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	const {
		page = 1,
		limit = 50,
		action = '',
		search = ''
	} = req.query as { action?: string; limit?: number; page?: number; search?: string };

	const where: Prisma.auditLogsWhereInput = {};
	if (action) where.action = { contains: action };
	if (search) {
		where.OR = [
			{ action: { contains: search } },
			{ targetUuid: { contains: search } },
			{ actor: { is: { username: { contains: search } } } }
		];
	}

	const count = await prisma.auditLogs.count({ where });
	const logs = await prisma.auditLogs.findMany({
		where,
		take: limit,
		skip: (page - 1) * limit,
		orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
		include: {
			actor: { select: { uuid: true, username: true } },
			actorApiKey: { select: { uuid: true, name: true, start: true } }
		}
	});

	return res.send({
		message: 'Successfully retrieved audit logs',
		count,
		logs: logs.map(log => {
			let metadata: unknown = null;
			if (log.metadata) {
				try {
					metadata = JSON.parse(log.metadata);
				} catch {
					metadata = log.metadata;
				}
			}
			return {
				id: log.id,
				uuid: log.uuid,
				action: log.action,
				actorAuthMethod: log.actorAuthMethod,
				actorUserId: log.actorUserId,
				actorApiKeyId: log.actorApiKeyId,
				targetType: log.targetType,
				targetUuid: log.targetUuid,
				metadata,
				requestIp: log.requestIp,
				userAgent: log.userAgent,
				createdAt: log.createdAt,
				actor: log.actor,
				apiKey: log.actorApiKey
			};
		})
	});
};
