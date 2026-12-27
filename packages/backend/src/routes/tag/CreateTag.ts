import type { FastifyReply } from 'fastify';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';

export const schema = {
	summary: 'Create tag',
	description: 'Create a new tag, optionally with parent tags for hierarchy filtering',
	tags: ['Tags'],
	body: z
		.object({
			name: z.string().describe('The name of the tag.'),
			parentUuids: z.array(z.string()).optional().describe('Parent tag UUIDs for hierarchy.')
		})
		.required(),
	response: {
		200: z.object({
			message: responseMessageSchema,
			tag: z.object({
				uuid: z.string().describe('The uuid of the tag.'),
				name: z.string().describe('The name of the tag.'),
				createdAt: z.date().describe('The date the tag was created.'),
				parents: z
					.array(z.object({ uuid: z.string(), name: z.string() }))
					.optional()
					.describe('Parent tags of this tag.')
			})
		}),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/tag/create',
	method: 'post',
	middlewares: ['apiKey', 'auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	const { name, parentUuids = [] } = req.body as { name: string; parentUuids?: string[] };

	const exists = await prisma.tags.findFirst({
		where: { name, userId: req.user.id }
	});
	if (exists) {
		void res.badRequest("There's already a tag with that name");
		return;
	}

	const uniqueParents = [...new Set(parentUuids)];
	let parents: { id: number; uuid: string; name: string }[] = [];
	if (uniqueParents.length) {
		parents = await prisma.tags.findMany({
			where: { uuid: { in: uniqueParents }, userId: req.user.id },
			select: { id: true, uuid: true, name: true }
		});
		if (parents.length !== uniqueParents.length) {
			void res.badRequest('One or more parent tags do not exist');
			return;
		}
	}

	const now = new Date();
	const newTag = await prisma.tags.create({
		data: {
			name,
			userId: req.user.id,
			uuid: uuidv4(),
			createdAt: now,
			editedAt: now
		}
	});

	if (parents.length) {
		await prisma.tagRelations.createMany({
			data: parents.map(parent => ({ parentId: parent.id, childId: newTag.id }))
		});
	}

	return res.send({
		message: 'Successfully created tag',
		tag: {
			uuid: newTag.uuid,
			name: newTag.name,
			createdAt: newTag.createdAt,
			parents: parents.map(parent => ({ uuid: parent.uuid, name: parent.name }))
		}
	});
};
