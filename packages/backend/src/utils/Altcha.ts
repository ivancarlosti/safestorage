import { createHmac } from 'node:crypto';
import { createChallenge, verifySolution } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';
import type { Challenge, Solution } from 'altcha-lib/types';
import { SETTINGS } from '@/structures/settings.js';

const CHALLENGE_TTL_MS = 1000 * 60 * 10;
const CHALLENGE_COST = 2000;

const usedChallenges = new Map<string, number>();

const hmacSecret = () => {
	if (!SETTINGS.secret) return 'safestorage-altcha-fallback-secret';
	return createHmac('sha256', SETTINGS.secret).update('safestorage-altcha-signature').digest('hex');
};

const dropExpiredChallenges = () => {
	const now = Date.now();
	for (const [id, expiresAt] of usedChallenges) {
		if (expiresAt <= now) usedChallenges.delete(id);
	}
};

export const createAltchaChallenge = async () => {
	return createChallenge({
		algorithm: 'PBKDF2/SHA-256',
		cost: CHALLENGE_COST,
		// Default one-byte key prefix ('00') keeps the browser solve under a
		// second while requiring a few hundred PBKDF2 derivations per challenge.
		deriveKey,
		expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
		hmacSignatureSecret: hmacSecret()
	});
};

interface AltchaPayload {
	challenge: Challenge;
	solution: Solution;
}

const decodePayload = (payload: string): AltchaPayload | null => {
	try {
		const decoded = Buffer.from(payload, 'base64').toString('utf8');
		const parsed = JSON.parse(decoded) as Partial<AltchaPayload>;
		if (!parsed.challenge?.parameters || !parsed.challenge.signature || !parsed.solution) return null;
		return parsed as AltchaPayload;
	} catch {
		return null;
	}
};

export const verifyAltchaPayload = async (payload: string | undefined | null) => {
	if (!SETTINGS.altchaEnabled) return true;
	if (!payload || typeof payload !== 'string') return false;

	const decoded = decodePayload(payload);
	if (!decoded) return false;

	const nonce = (decoded.challenge.parameters as { nonce?: unknown }).nonce;
	const challengeKey = `${decoded.challenge.signature}:${typeof nonce === 'string' ? nonce : ''}`;
	dropExpiredChallenges();
	if (usedChallenges.has(challengeKey)) return false;

	try {
		const result = await verifySolution({
			challenge: decoded.challenge,
			solution: decoded.solution,
			deriveKey,
			hmacSignatureSecret: hmacSecret()
		});

		if (!result.verified) return false;

		const expires = decoded.challenge.parameters.expiresAt;
		const expiresAt = typeof expires === 'number' ? expires * 1000 : Date.now() + CHALLENGE_TTL_MS;
		usedChallenges.set(challengeKey, expiresAt);
		return true;
	} catch {
		return false;
	}
};

export const resetAltchaChallengesForTests = () => usedChallenges.clear();
