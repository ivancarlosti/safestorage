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
import { fileListSelect } from '@/utils/FileQueries.js';
import { getTagWithDescendantIds } from '@/utils/TagHierarchy.js';

export const schema = {
	summary: 'Get tag',
	description: 'Gets the content of a tag, including files of its descendant tags',
	tags: ['Tags'],
	params: z
		.object({
			uuid: z.string().describe('The uuid of the tag.')
		})
		.required(),
	query: z.object({
		page: queryPageSchema,
		limit: queryLimitSchema
	}),
	response: {
		200: z.object({
			message: responseMessageSchema,
			name: z.string().describe('The name of the tag.'),
			count: z.number().describe('The number of files in the tag and its descendants.'),
			files: z.array(fileAsUserSchema)
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/tag/:uuid',
	method: 'get',
	middlewares: ['apiKey', 'auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	const { uuid } = req.params as { uuid: string };
	const { page = 1, limit = 50 } = req.query as { limit?: number; page?: number };

	const tag = await getTagWithDescendantIds(req.user.id, uuid);
	if (!tag) {
		void res.notFound('The tag could not be found');
		return;
	}

	const where = { tags: { some: { id: { in: tag.ids } } } };
	const count = await prisma.files.count({ where });
	const files = (await prisma.files.findMany({
		where,
		take: limit,
		skip: (page - 1) * limit,
		orderBy: { id: 'desc' },
		select: fileListSelect
	})) as unknown as ExtendedFile[];

	return res.send({
		message: 'Successfully retrieved tag',
		name: tag.name,
		files: files.map(modifiedFile => ({
			...modifiedFile,
			...constructFilePublicLink({
				req,
				fileName: modifiedFile.name,
				uuid: modifiedFile.uuid,
				isS3: modifiedFile.isS3,
				isWatched: modifiedFile.isWatched
			})
		})),
		count
	});
};
