import assert from 'node:assert/strict';
import process from 'node:process';
import { beforeEach, describe, it } from 'node:test';
import { solveChallenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';

process.env.DATABASE_URL ??= 'mysql://user:pass@127.0.0.1:3306/safestorage';

const { SETTINGS } = await import('../src/structures/settings.js');
const { createAltchaChallenge, resetAltchaChallengesForTests, verifyAltchaPayload } =
	await import('../src/utils/Altcha.js');
const { generateApiKey, getRequiredApiKeyScope, hasApiKeyScope, hashApiKey, normalizeScopes } =
	await import('../src/utils/ApiKeys.js');
const { validatePasswordPolicy } = await import('../src/utils/Auth.js');
const { clearAuthFailures, getAuthThrottleRemainingMs, recordAuthFailure, resetAuthThrottleForTests } =
	await import('../src/utils/AuthThrottle.js');
const { isTrustedOrigin } = await import('../src/utils/TrustedOrigins.js');
const {
	createTwoFactorToken,
	createTotp,
	decryptSecret,
	encryptSecret,
	generateRecoveryCodes,
	generateTotpSecret,
	hashRecoveryCode,
	verifyAndConsumeRecoveryCode,
	verifyTotpCode,
	verifyTwoFactorToken
} = await import('../src/utils/TwoFactor.js');

beforeEach(() => {
	SETTINGS.secret = 'test-secret-for-p0';
	SETTINGS.serviceName = 'SafeStorage Test';
	SETTINGS.altchaEnabled = true;
	resetAltchaChallengesForTests();
	resetAuthThrottleForTests();
	process.env.PUBLIC_ORIGIN = 'https://files.example.com';
});

describe('password policy', () => {
	it('requires 12 characters and at most 72 UTF-8 bytes', () => {
		assert.match(validatePasswordPolicy('short') ?? '', /at least 12/);
		assert.ok(validatePasswordPolicy('a'.repeat(11)) !== null);
		assert.equal(validatePasswordPolicy('a'.repeat(12)), null);
		assert.match(validatePasswordPolicy('é'.repeat(37)) ?? '', /at most 72 bytes/);
	});
});

describe('self-hosted ALTCHA', () => {
	it('creates and verifies a proof-of-work challenge and rejects replay', async () => {
		const challenge = await createAltchaChallenge();
		const solution = await solveChallenge({ challenge, deriveKey, timeout: 15_000 });
		assert.ok(solution, 'challenge should be solvable');

		const payload = Buffer.from(
			JSON.stringify({
				challenge: { parameters: challenge.parameters, signature: challenge.signature },
				solution
			})
		).toString('base64');

		assert.equal(await verifyAltchaPayload(payload), true);
		assert.equal(await verifyAltchaPayload(payload), false, 'a consumed challenge cannot be replayed');
		assert.equal(await verifyAltchaPayload('not-a-valid-payload'), false);
		assert.equal(await verifyAltchaPayload(undefined), false);
	});

	it('is skipped when disabled in settings', async () => {
		SETTINGS.altchaEnabled = false;
		assert.equal(await verifyAltchaPayload(undefined), true);
	});
});

describe('API keys', () => {
	it('hashes keys and never generates the same key twice', () => {
		const first = generateApiKey();
		const second = generateApiKey();
		assert.notEqual(first.plainText, second.plainText);
		assert.equal(first.hashed, hashApiKey(first.plainText));
		assert.ok(first.plainText.startsWith('ss_'));
	});

	it('normalizes scopes and enforces read/write implications', () => {
		assert.deepEqual(normalizeScopes(['files:read', 'files:read']), ['files:read']);
		assert.deepEqual(normalizeScopes(['unknown']), ['*']);
		assert.deepEqual(normalizeScopes(['*', 'files:read']), ['*']);
		assert.equal(hasApiKeyScope(['*'], 'admin:write'), true);
		assert.equal(hasApiKeyScope(['files:read'], 'files:write'), false);
		assert.equal(hasApiKeyScope(['files:write'], 'files:read'), true);
	});

	it('maps routes to scopes', () => {
		assert.equal(getRequiredApiKeyScope('POST', '/api/upload'), 'files:upload');
		assert.equal(getRequiredApiKeyScope('GET', '/api/files'), 'files:read');
		assert.equal(getRequiredApiKeyScope('POST', '/api/files/delete'), 'files:write');
		assert.equal(getRequiredApiKeyScope('GET', '/api/admin/service/settings'), 'admin:read');
		assert.equal(getRequiredApiKeyScope('POST', '/api/admin/service/settings'), 'admin:write');
		assert.equal(getRequiredApiKeyScope('GET', '/api/album/abc'), 'albums:read');
		assert.equal(getRequiredApiKeyScope('GET', '/api/audit-logs'), 'admin:read');
		assert.equal(getRequiredApiKeyScope('GET', '/api/user/me'), null);
	});
});

describe('trusted origins', () => {
	it('accepts configured and same-host origins and rejects others', () => {
		assert.equal(isTrustedOrigin(undefined), true);
		assert.equal(isTrustedOrigin('https://files.example.com'), true);
		assert.equal(
			isTrustedOrigin('http://localhost:3000', {
				headers: { host: 'localhost:3000' }
			} as any),
			true
		);
		assert.equal(isTrustedOrigin('https://evil.example.com'), false);
		assert.equal(
			isTrustedOrigin('https://evil.example.com', {
				headers: { host: 'files.example.com' }
			} as any),
			false
		);
	});
});

describe('two-factor authentication', () => {
	it('encrypts secrets and verifies TOTP codes', () => {
		const secret = generateTotpSecret();
		const encrypted = encryptSecret(secret);
		assert.notEqual(encrypted, secret);
		assert.equal(decryptSecret(encrypted), secret);

		const code = createTotp(secret, 'verify').generate();
		const step = verifyTotpCode(secret, code);
		assert.ok(step !== null && step > 0);
		assert.equal(verifyTotpCode(secret, 'not-a-code'), null);
	});

	it('uses single-use recovery codes', () => {
		const codes = generateRecoveryCodes();
		assert.equal(codes.length, 10);
		const hashes = codes.map(hashRecoveryCode);
		const [first, ...rest] = codes;
		const next = verifyAndConsumeRecoveryCode(hashes, first!);
		assert.ok(next);
		assert.equal(next!.length, hashes.length - 1);
		assert.equal(verifyAndConsumeRecoveryCode(next!, first!), null);
		assert.ok(rest.length > 0);
	});

	it('signs and validates short-lived continuation tokens per user', () => {
		const token = createTwoFactorToken(42);
		assert.equal(verifyTwoFactorToken(token, 42), true);
		assert.equal(verifyTwoFactorToken(token, 43), false);
		assert.equal(verifyTwoFactorToken(`${token}tampered`, 42), false);
	});
});

describe('auth throttle', () => {
	it('blocks after five failures and clears on success', () => {
		const keys = ['login:1.2.3.4', 'login:user@example.com'];
		for (let index = 0; index < 5; index++) recordAuthFailure(keys);
		assert.ok(getAuthThrottleRemainingMs(keys) > 0);
		clearAuthFailures(keys);
		assert.equal(getAuthThrottleRemainingMs(keys), 0);
	});
});
