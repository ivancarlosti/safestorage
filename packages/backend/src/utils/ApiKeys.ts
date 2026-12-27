import { createHash, randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import prisma from '@/structures/database.js';

export const API_KEY_PREFIX = 'ss_';
export const API_KEY_SCOPES = [
	'*',
	'files:read',
	'files:write',
	'files:upload',
	'albums:read',
	'albums:write',
	'tags:read',
	'tags:write',
	'admin:read',
	'admin:write'
] as const;

export type ApiKeyScope = (typeof API_KEY_SCOPES)[number];

export const API_KEY_SCOPE_LABELS: Record<string, string> = {
	'*': 'Full access',
	'files:read': 'Read files',
	'files:write': 'Manage files',
	'files:upload': 'Upload files',
	'albums:read': 'Read albums',
	'albums:write': 'Manage albums',
	'tags:read': 'Read tags',
	'tags:write': 'Manage tags',
	'admin:read': 'Read admin data',
	'admin:write': 'Change admin settings and data'
};

export const hashApiKey = (key: string) => createHash('sha256').update(key).digest('hex');

export const generateApiKey = () => {
	const plainText = `${API_KEY_PREFIX}${randomBytes(32).toString('hex')}`;
	return {
		plainText,
		hashed: hashApiKey(plainText),
		prefix: API_KEY_PREFIX.replace(/_$/, ''),
		start: plainText.slice(0, 12)
	};
};

export const normalizeScopes = (input: unknown): string[] => {
	if (input === undefined || input === null) return ['*'];
	if (!Array.isArray(input)) return ['*'];
	const scopes = [...new Set(input.filter((item): item is string => typeof item === 'string'))];
	if (!scopes.length) return ['*'];
	// Unknown scopes are ignored, but an explicit "*" always wins.
	if (scopes.includes('*')) return ['*'];
	const known = scopes.filter(scope => (API_KEY_SCOPES as readonly string[]).includes(scope));
	return known.length ? known : ['*'];
};

export const parseKeyPermissions = (permissions: string | null | undefined): string[] => {
	if (!permissions) return ['*'];
	try {
		return normalizeScopes(JSON.parse(permissions));
	} catch {
		return ['*'];
	}
};

export const serializeKeyPermissions = (scopes: string[]) => JSON.stringify(normalizeScopes(scopes));

export const hasApiKeyScope = (scopes: string[], required: string | null) => {
	if (!required) return true;
	if (scopes.includes('*')) return true;
	if (scopes.includes(required)) return true;
	// "write" implies the matching "read" scope.
	if (required.endsWith(':read')) {
		const writeScope = `${required.slice(0, -':read'.length)}:write`;
		if (scopes.includes(writeScope)) return true;
	}
	return false;
};

export const getRequiredApiKeyScope = (method: string, rawUrl: string): string | null => {
	const path = rawUrl.split('?')[0] ?? '';
	const isRead = method.toUpperCase() === 'GET' || method.toUpperCase() === 'HEAD';

	if (path.startsWith('/api/upload') || path.startsWith('/api/upload/process')) return 'files:upload';
	if (path.startsWith('/api/admin') || path.startsWith('/api/audit-logs') || path.startsWith('/api/settings')) {
		return isRead ? 'admin:read' : 'admin:write';
	}
	if (path.startsWith('/api/file/') || path.startsWith('/api/files')) {
		if (isRead || path === '/api/files/zip' || path === '/api/files/search' || path === '/api/files/duplicates') {
			return 'files:read';
		}
		return 'files:write';
	}
	if (path.startsWith('/api/album')) return isRead ? 'albums:read' : 'albums:write';
	if (path.startsWith('/api/tag')) return isRead ? 'tags:read' : 'tags:write';
	if (path.startsWith('/api/link')) return 'files:write';
	return null;
};

export const findActiveApiKey = async (plainTextKey: string) => {
	const apiKey = await prisma.apiKeys.findFirst({
		where: {
			keyHash: hashApiKey(plainTextKey),
			enabled: true,
			OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }]
		},
		include: {
			user: {
				select: {
					id: true,
					uuid: true,
					username: true,
					enabled: true,
					passwordEditedAt: true,
					roles: {
						select: {
							name: true
						}
					}
				}
			}
		}
	});

	if (!apiKey || !apiKey.user.enabled) return null;
	return apiKey;
};

export const requestHasApiKeyHeader = (req: FastifyRequest) => Boolean(req.headers['x-api-key']);

export const createApiKeyRecord = async (
	userId: number,
	options: { name?: string; permissions?: unknown; expiresAt?: Date | null } = {}
) => {
	const generated = generateApiKey();
	const now = new Date();

	const key = await prisma.apiKeys.create({
		data: {
			uuid: uuidv4(),
			userId,
			name: (options.name ?? '').trim().slice(0, 255),
			keyHash: generated.hashed,
			prefix: generated.prefix,
			start: generated.start,
			enabled: true,
			expiresAt: options.expiresAt ?? null,
			permissions: serializeKeyPermissions(normalizeScopes(options.permissions ?? ['*'])),
			createdAt: now
		},
		select: {
			id: true,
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

	return {
		...key,
		permissions: parseKeyPermissions(key.permissions),
		plainText: generated.plainText
	};
};
