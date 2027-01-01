import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import { fastifyCookie } from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import fstatic from '@fastify/static';
import type { FastifyError, FastifyRequest } from 'fastify';
import fastify, { LogController } from 'fastify';
import { jsonSchemaTransform } from 'fastify-type-provider-zod';
import jetpack from 'fs-jetpack';
import { cleanup } from 'unzipit';
import Routes from './structures/routes.js';
import { SETTINGS, loadSettings } from './structures/settings.js';
import Docs from './utils/Docs.js';
import { log, logError } from './utils/Logger.js';
import { applyDatabaseMigrations } from './utils/Migrations.js';
import Requirements from './utils/Requirements.js';
import { cleanExpiredSessions } from './utils/Session.js';
import { jumpstartStatistics } from './utils/StatsGenerator.js';
import { isTrustedOrigin } from './utils/TrustedOrigins.js';
import { startUpdateCheckSchedule } from './utils/UpdateCheck.js';
import { applyUploadSecurityHeaders } from './utils/UploadSecurity.js';
import { cleanupExpiredUploadSessions } from './utils/UploadSessions.js';
import { createConfiguredAccounts, VERSION } from './utils/Util.js';
import { fileWatcher, getFileWatcher } from './utils/Watcher.js';

// Create the Fastify server
const server = fastify({
	trustProxy: true,
	connectionTimeout: 600000,
	// Fastify 5 no longer accepts a pre-built logger through `logger` (it only
	// takes a configuration object); a ready-made pino instance goes here.
	loggerInstance: log,
	// Request logging is disabled here too, but through the controller: the
	// top-level `disableRequestLogging` option is deprecated (FSTDEP023) and is
	// removed in fastify@6. The `onRequest`/`onResponse` hooks below write the
	// request lines instead.
	logController: new LogController({ disableRequestLogging: true })
});

const watcher = getFileWatcher();

process.on('SIGINT', async () => {
	console.log('SIGINT received...');
	cleanup();
	await watcher.close();
	await server.close();
});

process.on('SIGTERM', async () => {
	console.log('SIGTERM received...');
	cleanup();
	await watcher.close();
	await server.close();
});

// Stray errors and exceptions capturers
process.on('uncaughtException', error => {
	logError(server.log, 'Uncaught exception', error);
});

process.on('unhandledRejection', error => {
	logError(server.log, 'Unhandled rejection', error);
});

const start = async () => {
	server.log.info(`Running SafeStorage v${VERSION}`);
	// Check the environment has all the requirements before running safestorage
	await Requirements(server.log);

	// Bring older database schemas up to date before touching any table
	await applyDatabaseMigrations(server.log);

	// Create the settings in the database
	await loadSettings();

	// Create the accounts declared through ACCOUNT_LOGIN (there is no implicit
	// default account: an instance without any declaration stays without users)
	await createConfiguredAccounts();

	// Register the fastify-sensible plugin
	await server.register(import('@fastify/sensible'));

	// Create the OpenAPI documentation
	await server.register(import('@fastify/swagger'), { ...Docs, transform: jsonSchemaTransform });
	await server.register(import('@scalar/fastify-api-reference'), {
		routePrefix: '/docs',
		configuration: {
			spec: {
				content: () => server.swagger()
			}
		}
	});

	// Enable cookie parsing
	await server.register(fastifyCookie, {
		secret: SETTINGS.secret,
		hook: 'onRequest',
		parseOptions: {}
	});

	// Reject state-changing cookie-authenticated requests from untrusted origins (CSRF).
	server.addHook('onRequest', async (req, res) => {
		if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
		if (!req.headers.origin || !req.cookies.token) return;
		if (!isTrustedOrigin(req.headers.origin, req)) {
			return res.code(403).send({ message: 'Origin not allowed' });
		}
	});

	// Route error handler
	// eslint-disable-next-line promise/prefer-await-to-callbacks
	server.setErrorHandler((error: FastifyError, _request, res) => {
		if (error.statusCode) {
			return res.send(error);
		} else {
			logError(server.log, 'Request failed', error);
			return res.internalServerError('Something went wrong');
		}
	});

	server.addHook('onResponse', (request, reply, done) => {
		if (
			!['/thumbs/', '/assets/'].some(path => request.url.startsWith(path)) ||
			process.env.NODE_ENV !== 'production'
		) {
			server.log.info({
				method: request.method,
				url: request.url,
				statusCode: reply.statusCode,
				responseTime: Math.ceil(reply.elapsedTime),
				ip: request.ip
			});
		}

		done();
	});

	// Enable form-data parsing
	server.addContentTypeParser('multipart/form-data', (_, __, done) => done(null));
	// Raw chunk bodies for resumable upload sessions are streamed straight to disk.
	server.addContentTypeParser('application/octet-stream', (_req, payload, done) => done(null, payload));

	// Add decorator for the user object to use with FastifyRequest
	server.decorateRequest('user', '');

	await server.register(helmet, {
		crossOriginResourcePolicy: false,
		contentSecurityPolicy: false,
		crossOriginEmbedderPolicy: false
	});

	await server.register(cors, {
		delegator: (req: FastifyRequest) => {
			const origin = req.headers.origin;
			const trusted = isTrustedOrigin(origin, req);
			return {
				origin: trusted,
				credentials: trusted,
				methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
				allowedHeaders: [
					'Accept',
					'Authorization',
					'Connection',
					'Cache-Control',
					'X-Requested-With',
					'Content-Type',
					'albumUuid',
					'albumlink',
					'x-album-visitor',
					'X-API-KEY',
					'X-Upload-Session-Token',
					// @safestorage/uploader headers
					'safestorage-chunk-number',
					'safestorage-chunks-total',
					'safestorage-uuid'
				],
				exposedHeaders: ['Retry-After'],
				maxAge: 86_400
			};
		}
	});

	// Create the neccessary folders

	jetpack.dir(fileURLToPath(new URL('../../../uploads/live', import.meta.url)));
	jetpack.dir(fileURLToPath(new URL('../../../uploads/tmp', import.meta.url)));
	jetpack.dir(fileURLToPath(new URL('../../../uploads/zips', import.meta.url)));
	jetpack.dir(fileURLToPath(new URL('../../../uploads/thumbs/preview', import.meta.url)));

	// Chokidar implementation
	fileWatcher();

	/*
		The settings hold credentials (the JWT secret and the S3 access keys among
		others) so their values are never printed in clear text. Only the names of
		the settings that are currently in use are listed.
	*/
	const settingNames = Object.keys(SETTINGS).sort((keyA, keyB) => keyA.localeCompare(keyB));
	server.log.debug(`SafeStorage is starting with the following configuration: ${settingNames.join(', ')}`);

	server.log.debug('');
	server.log.debug('Loading routes...');
	server.log.debug('');

	// Creating an scoped server instance to pass to the routes in
	// order to limit the rate-limit plugin to only the routes.
	await server.register(async instance => {
		// Scan and load routes into fastify
		await Routes.load(instance);
	});

	if (process.env.NODE_ENV === 'production') {
		server.addHook('onRequest', (req, _, next) => {
			// Only the method and the url are logged: the request itself holds
			// the cookies and the authorization headers.
			req.log.debug({
				method: req.method,
				url: req.url
			});
			next();
		});
	}

	// Serve uploads only if the user is running in DEV mode
	if (process.env.NODE_ENV !== 'production') {
		await server.register(fstatic, {
			root: fileURLToPath(new URL('../../../uploads', import.meta.url)),
			// Same protections nginx applies to /app/uploads in production: an
			// uploaded file is served as a sandboxed document without scripts.
			setHeaders: reply => applyUploadSecurityHeaders(reply)
		});
	}

	// Start the server
	await server.listen({ port: Number(SETTINGS.port), host: SETTINGS.host as string });

	// Remove expired sessions regularly, without keeping the process alive.
	setInterval(
		async () => {
			try {
				await cleanExpiredSessions();
				await cleanupExpiredUploadSessions();
			} catch (error) {
				logError(server.log, 'Could not clean expired sessions or upload sessions', error);
			}
		},
		60 * 60 * 1000
	).unref();

	// Uncomment this to generate a swagger.yml file with the OpenAPI documentation
	// const yaml = server.swagger({ yaml: true });
	// await jetpack.writeAsync('./swagger.yml', yaml);

	// Jumpstart statistics scheduler
	await jumpstartStatistics();

	// Check for updates
	await startUpdateCheckSchedule();
};

void start();
