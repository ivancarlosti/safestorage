import type { FastifyRequest } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import prisma from '@/structures/database.js';
import { logError, log } from '@/utils/Logger.js';

const SENSITIVE_KEY = /password|secret|token|api.?key|authorization|cookie|altcha|recovery|code/i;

const sanitizeMetadata = (value: unknown, depth = 0): unknown => {
	if (depth > 3) return '[truncated]';
	if (value === null || value === undefined) return value;
	if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}…` : value;
	if (typeof value === 'number' || typeof value === 'boolean') return value;
	if (Array.isArray(value)) return value.slice(0, 20).map(item => sanitizeMetadata(item, depth + 1));
	if (typeof value === 'object') {
		const output: Record<string, unknown> = {};
		for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
			output[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : sanitizeMetadata(entry, depth + 1);
		}
		return output;
	}
	if (typeof value === 'bigint') return value.toString();
	return '[unserializable]';
};

export interface AuditActor {
	apiKeyId?: number | null;
	authMethod?: string;
	userId?: number | null;
}

export const recordAuditLog = async ({
	action,
	actor,
	metadata,
	request,
	targetType,
	targetUuid
}: {
	action: string;
	actor?: AuditActor;
	metadata?: Record<string, unknown>;
	request?: FastifyRequest;
	targetType?: string;
	targetUuid?: string;
}) => {
	try {
		const reqUser = (request as { user?: { id?: number; apiKeyId?: number; authMethod?: string } } | undefined)
			?.user;
		const actorUserId = actor?.userId ?? reqUser?.id ?? null;
		const actorApiKeyId = actor?.apiKeyId ?? reqUser?.apiKeyId ?? null;
		const actorAuthMethod = actor?.authMethod ?? reqUser?.authMethod ?? 'system';

		await prisma.auditLogs.create({
			data: {
				uuid: uuidv4(),
				action,
				actorAuthMethod,
				actorUserId,
				actorApiKeyId,
				targetType: targetType ?? null,
				targetUuid: targetUuid ?? null,
				metadata: metadata ? JSON.stringify(sanitizeMetadata(metadata)) : null,
				requestIp: request?.ip ?? null,
				userAgent: request?.headers['user-agent']?.slice(0, 1000) ?? null
			}
		});
	} catch (error) {
		logError(log, 'Could not write the audit log entry', error);
	}
};

export const recordAuditLogFromRequest = async (
	request: FastifyRequest,
	action: string,
	options: { metadata?: Record<string, unknown>; targetType?: string; targetUuid?: string } = {}
) =>
	recordAuditLog({
		action,
		request,
		...(options.metadata ? { metadata: options.metadata } : {}),
		...(options.targetType ? { targetType: options.targetType } : {}),
		...(options.targetUuid ? { targetUuid: options.targetUuid } : {})
	});
