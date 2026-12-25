import { createHash, randomBytes } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import prisma from '@/structures/database.js';

export const SESSION_LIFETIME_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const SESSION_ROTATION_THRESHOLD_MS = SESSION_LIFETIME_MS / 2;

export const generateSessionToken = () => randomBytes(32).toString('hex');

export const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const createSession = async ({
	userId,
	ip,
	userAgent
}: {
	ip?: string | null;
	userAgent?: string | null;
	userId: number;
}) => {
	const token = generateSessionToken();
	const now = new Date();
	const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);

	const session = await prisma.sessions.create({
		data: {
			uuid: uuidv4(),
			userId,
			tokenHash: hashSessionToken(token),
			ip: ip ?? null,
			userAgent: userAgent ?? null,
			expiresAt,
			lastRotatedAt: now,
			createdAt: now
		},
		select: {
			id: true,
			expiresAt: true
		}
	});

	return { ...session, token };
};

export const findSessionByToken = async (token: string) => {
	const session = await prisma.sessions.findFirst({
		where: {
			tokenHash: hashSessionToken(token),
			expiresAt: { gt: new Date() }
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

	if (!session || !session.user.enabled) return null;
	return session;
};

export const shouldRotateSession = (session: { createdAt: Date; lastRotatedAt: Date | null }) => {
	const reference = session.lastRotatedAt ?? session.createdAt;
	return Date.now() - reference.getTime() > SESSION_ROTATION_THRESHOLD_MS;
};

export const rotateSessionToken = async (sessionId: number) => {
	const token = generateSessionToken();
	const now = new Date();
	const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);

	await prisma.sessions.update({
		where: { id: sessionId },
		data: {
			tokenHash: hashSessionToken(token),
			expiresAt,
			lastRotatedAt: now
		}
	});

	return { token, expiresAt };
};

export const deleteSessionByToken = async (token: string) => {
	await prisma.sessions.deleteMany({
		where: { tokenHash: hashSessionToken(token) }
	});
};

export const deleteSessionById = async (sessionId: number, userId: number) => {
	const deleted = await prisma.sessions.deleteMany({
		where: { id: sessionId, userId }
	});

	return deleted.count > 0;
};

export const deleteOtherUserSessions = async (userId: number, keepSessionId?: number) => {
	await prisma.sessions.deleteMany({
		where: {
			userId,
			...(keepSessionId ? { id: { not: keepSessionId } } : {})
		}
	});
};

export const deleteAllUserSessions = async (userId: number) => {
	await prisma.sessions.deleteMany({
		where: { userId }
	});
};

export const listUserSessions = async (userId: number) => {
	return prisma.sessions.findMany({
		where: {
			userId,
			expiresAt: { gt: new Date() }
		},
		select: {
			id: true,
			ip: true,
			userAgent: true,
			expiresAt: true,
			lastRotatedAt: true,
			createdAt: true
		},
		orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
	});
};

export const cleanExpiredSessions = async () => {
	await prisma.sessions.deleteMany({
		where: { expiresAt: { lte: new Date() } }
	});
};
