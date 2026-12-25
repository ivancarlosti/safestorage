export { SESSION_LIFETIME_MS as AUTH_TOKEN_MAX_AGE } from '@/utils/Session.js';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_BYTES = 72;

export const validatePasswordPolicy = (password: string): string | null => {
	if (password.length < PASSWORD_MIN_LENGTH) {
		return `Password must have at least ${PASSWORD_MIN_LENGTH} characters`;
	}
	if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
		return `Password must be at most ${PASSWORD_MAX_BYTES} bytes`;
	}
	return null;
};
