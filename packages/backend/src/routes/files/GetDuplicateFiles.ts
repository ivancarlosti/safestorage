import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { ExtendedFile, RequestWithUser } from '@/structures/interfaces.js';
import { fileAsUserSchema } from '@/structures/schemas/FileAsUser.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { constructFilePublicLink } from '@/utils/File.js';
import { fileListSelect } from '@/utils/FileQueries.js';

export const schema = {
	summary: 'Duplicate files',
	description: 'Lists groups of duplicate files (same hash and size) owned by the current account.',
	tags: ['Files'],
	response: {
		200: z.object({
			message: responseMessageSchema,
			groups: z.array(
				z.object({
					hash: z.string(),
					size: z.number(),
					count: z.number(),
					wastedBytes: z.number(),
					files: z.array(fileAsUserSchema)
				})
			),
			count: z.number().describe('Number of duplicate groups.'),
			wastedBytes: z.number().describe('Total bytes that could be reclaimed by keeping one copy per group.')
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/files/duplicates',
	method: 'get',
	middlewares: ['apiKey', 'auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	const grouped = await prisma.files.groupBy({
		by: ['hash', 'size'],
		where: { userId: req.user.id },
		_count: { _all: true }
	});

	const duplicateGroups = grouped
		.filter(group => group._count._all > 1)
		.sort((a, b) => b._count._all - a._count._all)
		.slice(0, 100);

	const hashes = [...new Set(duplicateGroups.map(group => group.hash))];
	const files = hashes.length
		? ((await prisma.files.findMany({
				where: { userId: req.user.id, hash: { in: hashes } },
				select: fileListSelect,
				orderBy: { createdAt: 'asc' }
			})) as unknown as ExtendedFile[])
		: [];

	const filesWithLinks = files.map(file => ({
		...file,
		...constructFilePublicLink({
			req,
			fileName: file.name,
			uuid: file.uuid,
			isS3: file.isS3,
			isWatched: file.isWatched
		})
	}));

	const groups = duplicateGroups.map(group => {
		const matching = filesWithLinks.filter(file => file.hash === group.hash && String(file.size) === group.size);
		const size = Number(group.size);
		return {
			hash: group.hash,
			size,
			count: group._count._all,
			wastedBytes: size * (group._count._all - 1),
			files: matching
		};
	});

	return res.send({
		message: 'Successfully retrieved duplicate files',
		groups,
		count: groups.length,
		wastedBytes: groups.reduce((total, group) => total + group.wastedBytes, 0)
	});
};
