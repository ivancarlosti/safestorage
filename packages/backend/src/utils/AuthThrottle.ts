/*
	Small in-memory brute-force throttle for local password and 2FA logins.
	The global rate-limit plugin still runs first; this adds an account-aware
	limit so one IP cannot spray many accounts and one account cannot be sprayed
	from many IPs within the same process.
*/
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

interface Entry {
	attempts: number[];
	blockedUntil?: number;
}

const failures = new Map<string, Entry>();

const now = () => Date.now();

const prune = (entry: Entry) => {
	const cutoff = now() - WINDOW_MS;
	entry.attempts = entry.attempts.filter(timestamp => timestamp > cutoff);
	if (entry.blockedUntil && entry.blockedUntil <= now()) delete entry.blockedUntil;
};

export const getAuthThrottleRemainingMs = (keys: string[]) => {
	let remaining = 0;
	for (const key of keys) {
		const entry = failures.get(key);
		if (!entry) continue;
		prune(entry);
		if (entry.blockedUntil) remaining = Math.max(remaining, entry.blockedUntil - now());
	}
	return remaining;
};

export const recordAuthFailure = (keys: string[]) => {
	const timestamp = now();
	for (const key of keys) {
		const entry = failures.get(key) ?? { attempts: [] };
		entry.attempts.push(timestamp);
		prune(entry);
		if (entry.attempts.length >= MAX_FAILURES) {
			entry.blockedUntil = timestamp + WINDOW_MS;
			entry.attempts = [];
		}
		failures.set(key, entry);
	}
};

export const clearAuthFailures = (keys: string[]) => {
	for (const key of keys) failures.delete(key);
};

export const resetAuthThrottleForTests = () => failures.clear();
