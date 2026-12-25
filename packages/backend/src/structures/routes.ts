import process from 'node:process';
import { URL, fileURLToPath, pathToFileURL } from 'node:url';
import type { FastifyInstance, FastifyRequest, FastifyReply, HookHandlerDoneFunction } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import jetpack from 'fs-jetpack';
import { recordAuditLogFromRequest } from '@/utils/AuditLogs.js';
import { logError } from '@/utils/Logger.js';
import { addSpaces } from '@/utils/Util.js';
import type { RouteOptions } from './interfaces.js';
import { SETTINGS } from './settings.js';

const defaultMiddlewares = ['ban'];

export default {
	load: async (server: FastifyInstance) => {
		// Add global rate limit
		await server.register(import('@fastify/rate-limit'), {
			global: true,
			max: SETTINGS.rateLimitMax,
			timeWindow: SETTINGS.rateLimitWindow
		});

		// Different extension for build and dev modes
		const extension = `${process.env.NODE_ENV === 'production' ? 'j' : 't'}s`;

		// Load the base schemas to extend from
		// const baseSchemaFiles = await jetpack.findAsync(fileURLToPath(new URL('schemas', import.meta.url)), {
		// 	matching: `*.${extension}`
		// });

		// for (const schemaFile of baseSchemaFiles) {
		// 	const schema = await import(pathToFileURL(schemaFile).href);
		// 	server.addSchema(schema.default);
		// }

		/*
			While in development we only want to match routes written in TypeScript but for production
			we need to change it to javascript files since they will be compiled.
		*/

		const allRouteFiles = await jetpack.findAsync(fileURLToPath(new URL('../routes', import.meta.url)), {
			matching: `*.${extension}`
		});

		const routeFiles = allRouteFiles.filter(file => !file.endsWith(`.schema.${extension}`));
		// const schemaFiles = allRouteFiles.filter(file => file.endsWith(`.schema.${extension}`));

		for (const routeFile of routeFiles) {
			try {
				const route = await import(pathToFileURL(routeFile).href);
				const options: RouteOptions = route.options;

				// Try to grab the schema file for the route
				// const routeFileName = routeFile.split('/').pop();
				// const schemaFile = schemaFiles.find(file => {
				// 	if (!routeFileName) return null;
				// 	return routeFile.replace(routeFileName, routeFileName?.replace('.', '.schema.')) === file;
				// });

				// let schema: any;
				// if (schemaFile) {
				// 	schema = (await import(pathToFileURL(schemaFile).href)).default;
				// }

				if (!options.url || !options.method) {
					server.log.warn(`Found route without URL or METHOD - ${routeFile}`);
					continue;
				}

				options.url = `${route.options?.ignoreRoutePrefix ? '' : '/api'}${options.url}`;

				// Init empty route's options object, if applicable
				if (!options.options) {
					options.options = {};
				}

				// Run middlewares if any, and in order of execution
				const middlewares: any[] = [];

				// Set default middlewares that need to be included
				for (const middleware of defaultMiddlewares) {
					const importedMiddleware = await import(
						pathToFileURL(fileURLToPath(new URL(`../middlewares/${middleware}.js`, import.meta.url))).href
					);
					middlewares.push(importedMiddleware.default);
				}

				// Now load the middlewares defined in the route file
				if (options.middlewares?.length) {
					for (const middleware of options.middlewares) {
						let name: string | unknown | undefined;
						let middlewareOptions: { [index: number | string]: any } | undefined;

						if (typeof middleware === 'string') {
							name = middleware;
						} else if (typeof middleware === 'object') {
							name = middleware.name;
							// Create a shallow copy of the middleware object, containing all properties but "name"
							middlewareOptions = { ...middleware };
							delete middlewareOptions.name;
						}

						// Assert that middleware name is a valid string
						if (!name || typeof name !== 'string') {
							server.log.error(`Invalid middleware options in route ${options.method} ${options.url}`);
							continue;
						}

						const importedMiddleware = await import(
							pathToFileURL(fileURLToPath(new URL(`../middlewares/${name}.js`, import.meta.url))).href
						);

						// Init anonymous function, to pass middleware options to the middleware on run, if applicable
						if (middlewareOptions) {
							middlewares.push((req: FastifyRequest, res: FastifyReply, next: HookHandlerDoneFunction) =>
								importedMiddleware.default(req, res, next, middlewareOptions)
							);
						} else {
							middlewares.push(importedMiddleware.default);
						}
					}
				}

				// Insert built middlewares array into route's options object
				// Only the shape of the route is logged: the whole route object,
				// middlewares options included, used to be dumped here
				if (options.debug) {
					const middlewareNames = (options.middlewares ?? []).map(middleware =>
						typeof middleware === 'string' ? middleware : String(middleware.name as string)
					);
					const middlewareList = middlewareNames.length > 0 ? middlewareNames.join(', ') : 'no middlewares';

					server.log.debug(`Route ${options.method.toUpperCase()} ${options.url} [${middlewareList}]`);
				}

				// Check one last time if there's a schema attached to the options object
				// if (!schema && options.schema) {
				// 	schema = options.schema;
				// }

				server.setValidatorCompiler(validatorCompiler);
				server.setSerializerCompiler(serializerCompiler);

				// Register the route in fastify
				server.withTypeProvider<ZodTypeProvider>().route({
					method: options.method.toUpperCase() as any,
					url: options.url,
					preHandler: middlewares,
					schema: route.schema ?? {},
					handler: async (req: FastifyRequest, res: FastifyReply) => {
						const result = await route.run(req, res);

						// Every successful administrative mutation is recorded in the audit trail.
						if (
							options.method.toUpperCase() !== 'GET' &&
							res.statusCode < 400 &&
							options.url.startsWith('/api/admin/')
						) {
							const params = (req.params ?? {}) as Record<string, unknown>;
							const target = params.uuid ?? params.code ?? params.ip ?? params.id;
							const targetUuid =
								typeof target === 'string' || typeof target === 'number' ? String(target) : undefined;
							const segments = options.url.split('/').filter(Boolean);
							const targetType = segments[2];
							void recordAuditLogFromRequest(
								req,
								`admin:${options.method.toUpperCase()} ${options.url}`,
								{
									...(targetType ? { targetType } : {}),
									...(targetUuid ? { targetUuid } : {})
								}
							);
						}

						return result;
					},
					config: {
						rateLimit: {
							max: options.options?.rateLimit?.max ?? SETTINGS.rateLimitMax,
							timeWindow: options.options?.rateLimit?.timeWindow ?? SETTINGS.rateLimitWindow
						}
					}
				});

				server.log.debug(
					`Found route |${route.schema ? ' SCHEMA |' : addSpaces('') + ' |'}${addSpaces(
						options.method.toUpperCase()
					)} ${options.url}`
				);
			} catch (error) {
				logError(server.log, `Failed to load the route file ${routeFile}`, error);
			}
		}
	}
};
