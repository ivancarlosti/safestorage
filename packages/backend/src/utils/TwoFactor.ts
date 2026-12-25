import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { SETTINGS } from '@/structures/settings.js';

const ENCRYPTION_PREFIX = 'v1:';

const deriveKey = () => createHash('sha256').update(`${SETTINGS.secret}:two-factor-encryption`).digest();

export const encryptSecret = (secret: string) => {
	const iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', deriveKey(), iv);
	const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
	const tag = cipher.getAuthTag();
	return `${ENCRYPTION_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
};

export const decryptSecret = (payload: string) => {
	if (!payload.startsWith(ENCRYPTION_PREFIX)) throw new Error('Invalid two-factor payload');
	const [ivPart, tagPart, encryptedPart] = payload.slice(ENCRYPTION_PREFIX.length).split(':');
	if (!ivPart || !tagPart || !encryptedPart) throw new Error('Invalid two-factor payload');

	const decipher = createDecipheriv('aes-256-gcm', deriveKey(), Buffer.from(ivPart, 'base64url'));
	decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
	return Buffer.concat([decipher.update(Buffer.from(encryptedPart, 'base64url')), decipher.final()]).toString('utf8');
};

export const createTotp = (secretBase32: string, label: string) =>
	new OTPAuth.TOTP({
		issuer: SETTINGS.serviceName || 'SafeStorage',
		label,
		algorithm: 'SHA1',
		digits: 6,
		period: 30,
		secret: OTPAuth.Secret.fromBase32(secretBase32)
	});

export const generateTotpSecret = () => new OTPAuth.Secret({ size: 20 }).base32;

export const getTotpUri = (secretBase32: string, label: string) => createTotp(secretBase32, label).toString();

export const verifyTotpCode = (secretBase32: string, code: string) => {
	const normalized = code.replaceAll(/\s+/g, '');
	if (!/^\d{6}$/.test(normalized)) return null;
	const delta = createTotp(secretBase32, 'verify').validate({ token: normalized, window: 1 });
	if (delta === null) return null;
	// Return the absolute 30-second step so callers can reject replays.
	return Math.floor(Date.now() / 30_000) + delta;
};

export const hashRecoveryCode = (code: string) =>
	createHash('sha256').update(code.trim().toUpperCase().replaceAll(/\s+/g, '')).digest('hex');

export const generateRecoveryCodes = (count = 10) => {
	const codes: string[] = [];
	for (let index = 0; index < count; index++) {
		const raw = randomBytes(5).toString('hex').toUpperCase();
		codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
	}
	return codes;
};

export const verifyAndConsumeRecoveryCode = (hashes: string[], code: string) => {
	const hash = hashRecoveryCode(code);
	const index = hashes.indexOf(hash);
	if (index === -1) return null;
	const next = [...hashes];
	next.splice(index, 1);
	return next;
};

const twoFactorTokenSecret = () => createHash('sha256').update(`${SETTINGS.secret}:2fa-challenge`).digest();

export const createTwoFactorToken = (userId: number) => {
	const expiresAt = Math.floor(Date.now() / 1000) + 10 * 60;
	const payload = `${userId}.${expiresAt}`;
	const signature = createHmac('sha256', twoFactorTokenSecret()).update(payload).digest('hex');
	return `${payload}.${signature}`;
};

export const verifyTwoFactorToken = (token: string | undefined, userId: number) => {
	if (!token) return false;
	const parts = token.split('.');
	if (parts.length !== 3) return false;
	const [idPart, expPart, signature] = parts;
	if (!idPart || !expPart || !signature) return false;
	if (!/^[0-9a-f]{64}$/.test(signature)) return false;
	if (Number(idPart) !== userId) return false;
	const expiresAt = Number(expPart);
	if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) return false;
	const expected = createHmac('sha256', twoFactorTokenSecret()).update(`${idPart}.${expPart}`).digest('hex');
	try {
		return timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
	} catch {
		return false;
	}
};
