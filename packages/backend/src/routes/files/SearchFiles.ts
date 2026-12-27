import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { ExtendedFile, RequestWithUser } from '@/structures/interfaces.js';
import { fileAsUserSchema } from '@/structures/schemas/FileAsUser.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { queryLimitSchema } from '@/structures/schemas/QueryLimit.js';
import { queryPageSchema } from '@/structures/schemas/QueryPage.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { constructFilePublicLink } from '@/utils/File.js';
import { buildFileWhere, fileListSelect } from '@/utils/FileQueries.js';

export const schema = {
	summary: 'Search files',
	description: 'Unified library search with text, type, collection, source and creator filters.',
	tags: ['Files'],
	query: z.object({
		page: queryPageSchema,
		limit: queryLimitSchema
	}),
	body: z.object({
		text: z.string().optional(),
		search: z.string().optional(),
		type: z.string().optional(),
		tagUuid: z.string().optional(),
		albumUuid: z.string().optional(),
		withoutAlbums: z.boolean().optional(),
		source: z.string().optional(),
		creator: z.string().optional(),
		quarantine: z.boolean().optional(),
		page: z.number().int().min(1).optional(),
		limit: z.number().int().min(1).max(200).optional()
	}),
	response: {
		200: z.object({
			message: responseMessageSchema,
			files: z.array(fileAsUserSchema),
			count: z.number()
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/files/search',
	method: 'post',
	middlewares: ['apiKey', 'auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	const query = req.query as { limit?: number; page?: number };
	const body = (req.body ?? {}) as {
		albumUuid?: string;
		creator?: string;
		limit?: number;
		page?: number;
		quarantine?: boolean;
		search?: string;
		source?: string;
		tagUuid?: string;
		text?: string;
		type?: string;
		withoutAlbums?: boolean;
	};

	const page = body.page ?? query.page ?? 1;
	const limit = body.limit ?? query.limit ?? 50;
	const search = (body.text ?? body.search ?? '').trim();

	const where = buildFileWhere(req.user.id, {
		...(search ? { search } : {}),
		...(body.type ? { type: body.type } : {}),
		...(body.tagUuid ? { tagUuid: body.tagUuid } : {}),
		...(body.albumUuid ? { albumUuid: body.albumUuid } : {}),
		...(body.withoutAlbums === undefined ? {} : { withoutAlbums: body.withoutAlbums }),
		...(body.source ? { source: body.source } : {}),
		...(body.creator ? { creator: body.creator } : {}),
		...(body.quarantine === undefined ? {} : { quarantine: body.quarantine })
	});

	const count = await prisma.files.count({ where });
	const files = (await prisma.files.findMany({
		where,
		take: limit,
		skip: (page - 1) * limit,
		orderBy: { createdAt: 'desc' },
		select: fileListSelect
	})) as unknown as ExtendedFile[];

	return res.send({
		message: 'Successfully searched files',
		files: files.map(file => ({
			...file,
			...constructFilePublicLink({
				req,
				fileName: file.name,
				uuid: file.uuid,
				isS3: file.isS3,
				isWatched: file.isWatched
			})
		})),
		count
	});
};
