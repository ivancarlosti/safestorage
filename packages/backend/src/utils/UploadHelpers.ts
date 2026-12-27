import type { FastifyReply } from 'fastify';
import prisma from '@/structures/database.js';
import type { RequestUser } from '@/structures/interfaces.js';
import { SETTINGS } from '@/structures/settings.js';
import { albumAccessWhere } from '@/utils/AlbumAccess.js';
import { findSessionByToken } from '@/utils/Session.js';

export const authUser = async (authorization?: string | null) => {
	if (!authorization) return null;

	const token = authorization.split(' ')[1];
	if (!token) throw new Error('Malformed authorization header');

	const session = await findSessionByToken(token);
	if (!session) throw new Error('Invalid token');

	return {
		id: session.user.id,
		uuid: session.user.uuid,
		username: session.user.username,
		roles: session.user.roles,
		apiKey: null,
		passwordEditedAt: session.user.passwordEditedAt,
		authMethod: 'session',
		sessionId: session.id
	} as RequestUser;
};

export type UploadTarget =
	| { albumId: null; type: 'none' }
	| { albumId: number; type: 'album' }
	| { albumId: number; linkUuid: string; type: 'link' };

/*
	Browsers report an empty `type` for formats they cannot name (an `.iso`
	image, for instance). An empty value is not a usable MIME type: it becomes
	the object's Content-Type on the multipart path and the database row that
	`UploadProcess` writes. Every upload path uses this fallback so the stored
	metadata and the database always agree.
*/
export const normalizeContentType = (contentType?: string | null) => contentType || 'application/octet-stream';

export type UploadTargetValidation = { error: string; status: number } | { target: UploadTarget };

/*
	Works out where an upload should go and whether the caller is allowed to send
	it. Public links can accept uploads even when the instance is not in public
	mode, while guests uploading without a link still need public mode. Both are
	disabled together by the anonymous uploads master switch.
*/
export const validateUploadTarget = async ({
	albumUuid,
	linkIdentifier,
	user
}: {
	albumUuid?: string | null | undefined;
	linkIdentifier?: string | null | undefined;
	user?: RequestUser | undefined;
}): Promise<UploadTargetValidation> => {
	if (linkIdentifier) {
		const link = await prisma.links.findFirst({
			where: {
				identifier: linkIdentifier,
				enabled: true
			},
			select: {
				albumId: true,
				allowUploads: true,
				expiresAt: true,
				uuid: true
			}
		});

		if (!link) return { error: "The link is disabled or it doesn't exist", status: 404 };
		if (link.expiresAt && link.expiresAt < new Date()) return { error: 'The link has expired', status: 404 };
		if (!link.allowUploads) return { error: 'This link does not allow uploads', status: 403 };
		if (!SETTINGS.anonymousUploadsEnabled) return { error: 'Anonymous uploads are disabled', status: 403 };

		return { target: { albumId: link.albumId, linkUuid: link.uuid, type: 'link' } };
	}

	if (!albumUuid) {
		if (!user) {
			if (!SETTINGS.anonymousUploadsEnabled) return { error: 'Anonymous uploads are disabled', status: 403 };
			if (!SETTINGS.publicMode) {
				return { error: 'Only registered users are allowed to upload files.', status: 401 };
			}
		}

		return { target: { albumId: null, type: 'none' } };
	}

	if (!user) return { error: 'Only registered users can upload files to an album.', status: 401 };

	const album = await prisma.albums.findFirst({
		where: albumAccessWhere(user.id, albumUuid),
		select: {
			id: true
		}
	});

	if (!album) return { error: "Album doesn't exist or the user has no access to it.", status: 400 };

	return { target: { albumId: album.id, type: 'album' } };
};

const uploadErrorNames: Record<number, string> = {
	400: 'Bad Request',
	401: 'Unauthorized',
	403: 'Forbidden',
	404: 'Not Found',
	413: 'Payload Too Large'
};

export const sendUploadTargetError = (res: FastifyReply, validation: { error: string; status: number }) => {
	void res.code(validation.status).send({
		statusCode: validation.status,
		error: uploadErrorNames[validation.status] ?? 'Bad Request',
		message: validation.error
	});
};
