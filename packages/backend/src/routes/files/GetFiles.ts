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
	summary: 'Get files',
	description: 'Get all the files',
	tags: ['Files'],
	query: z.object({
		page: queryPageSchema,
		limit: queryLimitSchema,
		search: z.string().optional().describe('The text you want to search within your files.'),
		withoutAlbums: z
			.enum(['true', 'false', '1', '0'])
			.optional()
			.describe('Only return files that are not in any album.'),
		type: z.string().optional().describe('Filter by MIME type or MIME group (image, video, application/pdf…).'),
		tagUuid: z.string().optional().describe('Only return files attached to this tag.'),
		albumUuid: z.string().optional().describe('Only return files attached to this album.'),
		source: z.string().optional().describe('Filter by source URL.'),
		creator: z.string().optional().describe('Filter by source creator.')
	}),
	response: {
		200: z.object({
			message: responseMessageSchema,
			files: z.array(fileAsUserSchema),
			count: z.number().describe('The amount of files that exist.')
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/files',
	method: 'get',
	middlewares: ['apiKey', 'auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	const {
		page = 1,
		limit = 50,
		search = '',
		withoutAlbums,
		type,
		tagUuid,
		albumUuid,
		source,
		creator
	} = req.query as {
		albumUuid?: string;
		creator?: string;
		limit?: number;
		page?: number;
		search?: string;
		source?: string;
		tagUuid?: string;
		type?: string;
		withoutAlbums?: '0' | '1' | 'false' | 'true';
	};

	const dbSearchObject = buildFileWhere(req.user.id, {
		search,
		withoutAlbums: withoutAlbums === 'true' || withoutAlbums === '1',
		...(type ? { type } : {}),
		...(tagUuid ? { tagUuid } : {}),
		...(albumUuid ? { albumUuid } : {}),
		...(source ? { source } : {}),
		...(creator ? { creator } : {})
	});

	const count = await prisma.files.count({ where: dbSearchObject });

	const files = (await prisma.files.findMany({
		take: limit,
		skip: (page - 1) * limit,
		where: dbSearchObject,
		select: fileListSelect,
		orderBy: { createdAt: 'desc' }
	})) as unknown as ExtendedFile[];

	const readyFiles = files.map(file => ({
		...file,
		...constructFilePublicLink({
			req,
			fileName: file.name,
			uuid: file.uuid,
			isS3: file.isS3,
			isWatched: file.isWatched
		})
	}));

	return res.send({
		message: 'Successfully retrieved files',
		files: readyFiles,
		count
	});
};
