import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import prisma from '@/structures/database.js';
import type { RequestWithUser } from '@/structures/interfaces.js';
import { http4xxErrorSchema } from '@/structures/schemas/HTTP4xxError.js';
import { http5xxErrorSchema } from '@/structures/schemas/HTTP5xxError.js';
import { responseMessageSchema } from '@/structures/schemas/ResponseMessage.js';
import { fileOwnerWhere } from '@/utils/AlbumAccess.js';
import { recordAuditLog } from '@/utils/AuditLogs.js';

export const schema = {
	summary: 'Update file metadata',
	description: 'Updates source, creator, title, notes or publication date of a file you own.',
	tags: ['Files'],
	params: z.object({ uuid: z.string() }),
	body: z.object({
		sourceUrl: z.string().max(1024).nullable().optional(),
		sourceCreator: z.string().max(255).nullable().optional(),
		sourceCreatorUrl: z.string().max(1024).nullable().optional(),
		sourceTitle: z.string().max(512).nullable().optional(),
		sourceNotes: z.string().max(10000).nullable().optional(),
		sourcePublishedDate: z.string().nullable().optional()
	}),
	response: {
		200: z.object({ message: responseMessageSchema }),
		'4xx': http4xxErrorSchema,
		'5xx': http5xxErrorSchema
	}
};

export const options = {
	url: '/file/:uuid/edit',
	method: 'post',
	middlewares: ['apiKey', 'auth']
};

export const run = async (req: RequestWithUser, res: FastifyReply) => {
	const { uuid } = req.params as { uuid: string };
	const body = (req.body ?? {}) as {
		sourceCreator?: string | null;
		sourceCreatorUrl?: string | null;
		sourceNotes?: string | null;
		sourcePublishedDate?: string | null;
		sourceTitle?: string | null;
		sourceUrl?: string | null;
	};

	const file = await prisma.files.findFirst({
		where: fileOwnerWhere(req.user.id, uuid),
		select: { id: true }
	});
	if (!file) {
		void res.notFound("The file doesn't exist or doesn't belong to the user");
		return;
	}

	const data: Record<string, unknown> = { editedAt: new Date() };
	if (body.sourceUrl !== undefined) data.sourceUrl = body.sourceUrl?.trim() || null;
	if (body.sourceCreator !== undefined) data.sourceCreator = body.sourceCreator?.trim() || null;
	if (body.sourceCreatorUrl !== undefined) data.sourceCreatorUrl = body.sourceCreatorUrl?.trim() || null;
	if (body.sourceTitle !== undefined) data.sourceTitle = body.sourceTitle?.trim() || null;
	if (body.sourceNotes !== undefined) data.sourceNotes = body.sourceNotes?.trim() || null;
	if (body.sourcePublishedDate !== undefined) {
		if (body.sourcePublishedDate === null || body.sourcePublishedDate === '') {
			data.sourcePublishedDate = null;
		} else {
			const date = new Date(body.sourcePublishedDate);
			if (Number.isNaN(date.getTime())) {
				void res.badRequest('sourcePublishedDate must be a valid date');
				return;
			}
			data.sourcePublishedDate = date;
		}
	}

	await prisma.files.update({ where: { uuid }, data });

	await recordAuditLog({
		action: 'file.metadata_updated',
		request: req,
		targetType: 'file',
		targetUuid: uuid,
		metadata: { fields: Object.keys(body) }
	});

	return res.send({ message: 'Successfully updated file metadata' });
};
