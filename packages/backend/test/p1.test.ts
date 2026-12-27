import assert from 'node:assert/strict';
import process from 'node:process';
import { afterEach, describe, it } from 'node:test';

process.env.DATABASE_URL ??= 'mysql://user:pass@127.0.0.1:3306/safestorage';

const { SETTINGS } = await import('../src/structures/settings.js');
const { default: prisma } = await import('../src/structures/database.js');
const { buildFileWhere, fileListSelect } = await import('../src/utils/FileQueries.js');
const { generateSessionToken, hashSessionToken, parseSessionMetadata, uploadSessionChunkPath } =
	await import('../src/utils/UploadSessions.js');
const { getTagWithDescendantIds } = await import('../src/utils/TagHierarchy.js');
const { constructFilePublicLink } = await import('../src/utils/File.js');
const { getRequiredApiKeyScope } = await import('../src/utils/ApiKeys.js');

const originals = {
	tagsFindFirst: prisma.tags.findFirst,
	tagRelationsFindMany: prisma.tagRelations.findMany
};
const originalSettings = {
	S3Private: SETTINGS.S3Private,
	S3StoreThumbnails: SETTINGS.S3StoreThumbnails,
	S3Endpoint: SETTINGS.S3Endpoint,
	S3PublicUrl: SETTINGS.S3PublicUrl,
	useNetworkStorage: SETTINGS.useNetworkStorage,
	serveUploadsFrom: SETTINGS.serveUploadsFrom
};

afterEach(() => {
	(prisma.tags as any).findFirst = originals.tagsFindFirst;
	(prisma.tagRelations as any).findMany = originals.tagRelationsFindMany;
	Object.assign(SETTINGS, originalSettings);
});

describe('file filters and search', () => {
	it('builds withoutAlbums, tag, album, type and source filters', () => {
		const where = buildFileWhere(7, {
			search: 'cat',
			withoutAlbums: true,
			tagUuid: 'tag-1',
			albumUuid: 'album-1',
			type: 'image',
			source: 'example.com',
			creator: 'artist'
		});
		assert.equal(where.userId, 7);
		assert.deepEqual(where.albums, { some: { uuid: 'album-1' } });
		assert.deepEqual(where.tags, { some: { uuid: 'tag-1', userId: 7 } });
		assert.deepEqual(where.type, { startsWith: 'image/' });
		assert.deepEqual(where.sourceUrl, { contains: 'example.com' });
		assert.deepEqual(where.sourceCreator, { contains: 'artist' });
		assert.ok(Array.isArray(where.OR) && where.OR.length >= 6);
	});

	it('uses the without-albums filter when no album is selected', () => {
		const where = buildFileWhere(1, { withoutAlbums: true });
		assert.deepEqual(where.albums, { none: {} });
	});

	it('selects the extended metadata fields', () => {
		assert.equal(fileListSelect.sourceCreator, true);
		assert.equal(fileListSelect.sourcePublishedDate, true);
		assert.equal(fileListSelect.processingStatus, true);
		assert.equal(fileListSelect.width, true);
	});
});

describe('resumable upload sessions', () => {
	it('generates unique tokens and hashes them', () => {
		const first = generateSessionToken();
		const second = generateSessionToken();
		assert.notEqual(first, second);
		assert.equal(first.length, 64);
		assert.notEqual(hashSessionToken(first), first);
		assert.equal(hashSessionToken(first), hashSessionToken(first));
	});

	it('parses only known source metadata fields', () => {
		const parsed = parseSessionMetadata(
			JSON.stringify({ sourceUrl: 'https://example.com', sourceCreator: 'me', ignored: 'x' })
		);
		assert.deepEqual(parsed, { sourceUrl: 'https://example.com', sourceCreator: 'me' });
		assert.deepEqual(parseSessionMetadata('not-json'), {});
		assert.deepEqual(parseSessionMetadata(null), {});
	});

	it('builds isolated session chunk paths', () => {
		const first = uploadSessionChunkPath('session-a', 1);
		const second = uploadSessionChunkPath('session-a', 2);
		assert.notEqual(first, second);
		assert.ok(first.endsWith('/session-a/1'));
	});
});

describe('tag hierarchy', () => {
	it('returns the root and all descendant tag ids', async () => {
		(prisma.tags as any).findFirst = async () => ({ id: 1, name: 'Root' });
		(prisma.tagRelations as any).findMany = async () => [
			{ parentId: 1, childId: 2 },
			{ parentId: 2, childId: 3 },
			{ parentId: 3, childId: 1 } // cycle guard
		];

		const result = await getTagWithDescendantIds(1, 'root-uuid');
		assert.ok(result);
		assert.equal(result!.name, 'Root');
		assert.deepEqual(new Set(result!.ids), new Set([1, 2, 3]));
	});

	it('returns null when the tag does not belong to the user', async () => {
		(prisma.tags as any).findFirst = async () => null;
		assert.equal(await getTagWithDescendantIds(1, 'missing'), null);
	});
});

describe('S3 private links and scopes', () => {
	it('points private S3 files and thumbnails at API routes', () => {
		SETTINGS.S3Private = true;
		SETTINGS.S3StoreThumbnails = true;
		SETTINGS.useNetworkStorage = true;
		SETTINGS.serveUploadsFrom = '';
		SETTINGS.S3Endpoint = 'https://s3.example.com/bucket';
		SETTINGS.S3PublicUrl = '';

		const link = constructFilePublicLink({
			req: { headers: { host: 'files.example.com' }, protocol: 'https' } as any,
			fileName: 'abc.png',
			uuid: 'file-uuid',
			isS3: true
		});
		assert.equal(link.url, 'https://files.example.com/api/file/file-uuid/raw');
		assert.equal(link.thumb, 'https://files.example.com/api/file/file-uuid/thumb');
	});

	it('requires only read scope for search and duplicates', () => {
		assert.equal(getRequiredApiKeyScope('POST', '/api/files/search'), 'files:read');
		assert.equal(getRequiredApiKeyScope('GET', '/api/files/duplicates'), 'files:read');
	});
});
