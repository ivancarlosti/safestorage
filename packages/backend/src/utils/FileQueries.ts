import type { Prisma } from '@/generated/prisma/client.js';

export const fileListSelect = {
	createdAt: true,
	editedAt: true,
	hash: true,
	ip: true,
	name: true,
	original: true,
	size: true,
	type: true,
	uuid: true,
	quarantine: true,
	isS3: true,
	isWatched: true,
	sourceUrl: true,
	sourceCreator: true,
	sourceCreatorUrl: true,
	sourceTitle: true,
	sourceNotes: true,
	sourcePublishedDate: true,
	width: true,
	height: true,
	processingStatus: true
} satisfies Prisma.filesSelect;

export interface FileFilters {
	albumUuid?: string | undefined;
	creator?: string | undefined;
	quarantine?: boolean | undefined;
	search?: string | undefined;
	source?: string | undefined;
	tagUuid?: string | undefined;
	type?: string | undefined;
	withoutAlbums?: boolean | undefined;
}

export const buildFileWhere = (userId: number, filters: FileFilters): Prisma.filesWhereInput => {
	const where: Prisma.filesWhereInput = { userId };

	if (filters.search) {
		where.OR = [
			{ name: { contains: filters.search } },
			{ original: { contains: filters.search } },
			{ sourceUrl: { contains: filters.search } },
			{ sourceCreator: { contains: filters.search } },
			{ sourceTitle: { contains: filters.search } },
			{ sourceNotes: { contains: filters.search } },
			{ tags: { some: { name: { contains: filters.search }, userId } } }
		];
	}

	if (filters.withoutAlbums) where.albums = { none: {} };
	if (filters.albumUuid) where.albums = { some: { uuid: filters.albumUuid } };
	if (filters.tagUuid) where.tags = { some: { uuid: filters.tagUuid, userId } };
	if (filters.source) where.sourceUrl = { contains: filters.source };
	if (filters.creator) where.sourceCreator = { contains: filters.creator };
	if (filters.quarantine !== undefined) where.quarantine = filters.quarantine;
	if (filters.type) {
		where.type = filters.type.includes('/') ? filters.type : { startsWith: `${filters.type}/` };
	}

	return where;
};
