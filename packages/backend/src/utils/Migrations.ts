import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { logError } from './Logger.js';

const require = createRequire(import.meta.url);
const backendDirectory = fileURLToPath(new URL('../../', import.meta.url));
const prismaConfig = fileURLToPath(new URL('../../prisma.config.ts', import.meta.url));

const runPrismaMigrateDeploy = async (): Promise<string> => {
	const prismaCli = require.resolve('prisma/build/index.js');

	return new Promise((resolve, reject) => {
		const child = spawn(process.execPath, [prismaCli, 'migrate', 'deploy', '--config', prismaConfig], {
			cwd: backendDirectory,
			env: {
				...process.env,
				HOME: process.env.HOME || backendDirectory
			},
			stdio: ['ignore', 'pipe', 'pipe']
		});

		let output = '';

		child.stdout.on('data', (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.stderr.on('data', (chunk: Buffer) => {
			output += chunk.toString();
		});
		child.on('error', reject);
		child.on('close', code => {
			if (code === 0) {
				resolve(output);
				return;
			}

			reject(new Error(output.trim() || `prisma migrate deploy exited with code ${code}`));
		});
	});
};

/**
 * Applies pending Prisma migrations whenever the backend starts, so databases
 * created by an older SafeStorage release are upgraded in place before any
 * query touches the new schema.
 *
 * The combined container still runs `migrate deploy` in its entrypoint (with
 * connection retries while the database boots) and exports
 * `SAFESTORAGE_MIGRATIONS_APPLIED=1` so the backend does not run it twice.
 * `SKIP_MIGRATIONS` disables the automatic run everywhere.
 */
export const applyDatabaseMigrations = async (log: any) => {
	if (process.env.SKIP_MIGRATIONS) {
		log.debug('SKIP_MIGRATIONS is set, skipping database migrations');
		return;
	}

	if (process.env.SAFESTORAGE_MIGRATIONS_APPLIED === '1') {
		log.debug('Database migrations already applied by the container entrypoint');
		return;
	}

	log.info('Applying database migrations...');

	try {
		const output = await runPrismaMigrateDeploy();
		for (const rawLine of output.split(/\r?\n/u)) {
			const line = rawLine.trim();
			if (line) log.info(line);
		}
		log.info('Database migrations are up to date');
	} catch (error) {
		logError(log, 'Database migration failed', error);
		process.exit(1);
	}
};
