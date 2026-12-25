import type { FastifyRequest } from 'fastify';
import { SETTINGS } from '@/structures/settings.js';

const configuredOrigins = () => {
	const origins = new Set<string>();

	const add = (value?: string | null) => {
		if (!value) return;
		for (const part of value.split(',')) {
			const candidate = part.trim();
			if (!candidate) continue;
			try {
				const url = new URL(candidate);
				if (url.protocol === 'http:' || url.protocol === 'https:') origins.add(url.origin);
			} catch {
				// Ignore malformed values: they are validated where they are saved.
			}
		}
	};

	add(process.env.PUBLIC_ORIGIN);
	add(process.env.TRUSTED_ORIGINS);
	add(process.env.SITE_URL);
	add(SETTINGS.instanceUrl);
	add(SETTINGS.metaDomain);
	add(SETTINGS.serveUploadsFrom);

	return origins;
};

const isLoopbackOrigin = (origin: string) => {
	try {
		const { hostname, protocol } = new URL(origin);
		return (
			(protocol === 'http:' || protocol === 'https:') &&
			(hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1')
		);
	} catch {
		return false;
	}
};

export const isTrustedOrigin = (origin: string | undefined | null, req?: FastifyRequest) => {
	if (!origin) return true;

	let originUrl: URL;
	try {
		originUrl = new URL(origin);
	} catch {
		return false;
	}

	if (configuredOrigins().has(originUrl.origin)) return true;

	if (req?.headers.host && originUrl.host === req.headers.host) return true;

	if (process.env.NODE_ENV !== 'production' && isLoopbackOrigin(originUrl.origin)) return true;

	return false;
};

export const hasTrustedOrigin = (req: FastifyRequest) => isTrustedOrigin(req.headers.origin, req);
