import assert from 'node:assert/strict';
import process from 'node:process';
import { after, beforeEach, describe, it } from 'node:test';

/*
	`structures/database.ts` builds the Prisma adapter from DATABASE_URL at import
	time, so set a placeholder before loading the route. No connection is opened:
	the queried delegates are replaced with an in-memory fixture in each test.
*/
process.env.DATABASE_URL ??= 'mysql://user:pass@127.0.0.1:3306/safestorage';

const { run } = await import('../src/routes/album/BulkAddFilesToAlbum.js');
const { default: prisma } = await import('../src/structures/database.js');

type FakeAlbum = {
	id: number;
	uuid: string;
	userId: number;
	name: string;
	editedAt: Date | null;
	files: Set<string>;
	members: { userId: number }[];
};

type FakeFile = {
	id: number;
	uuid: string;
	userId: number;
	albumIds: Set<number>;
};

let albums: FakeAlbum[];
let files: FakeFile[];

const originals = {
	albumsFindFirst: prisma.albums.findFirst,
	albumsUpdate: prisma.albums.update,
	filesFindMany: prisma.files.findMany,
	filesUpdate: prisma.files.update
};

const createReply = () => {
	const result: { body: unknown; statusCode: number } = { body: undefined, statusCode: 0 };
	const res: any = {
		badRequest(message: string) {
			result.statusCode = 400;
			result.body = message;
			return res;
		},
		internalServerError(message: string) {
			result.statusCode = 500;
			result.body = message;
			return res;
		},
		notFound(message: string) {
			result.statusCode = 404;
			result.body = message;
			return res;
		},
		send(payload: unknown) {
			result.statusCode = 200;
			result.body = payload;
			return res;
		}
	};

	return { res, result };
};

const invokeBulkAdd = async (userId: number, body: { album: string; files: string[] }[]) => {
	const { res, result } = createReply();
	await run({ body, log: { error() {} }, user: { id: userId } } as any, res);
	return result;
};

beforeEach(() => {
	albums = [
		{
			editedAt: null,
			files: new Set(),
			id: 1,
			members: [],
			name: 'Victim album',
			userId: 22,
			uuid: 'album-victim'
		},
		{
			editedAt: null,
			files: new Set(),
			id: 2,
			members: [],
			name: 'Attacker album',
			userId: 11,
			uuid: 'album-attacker'
		},
		{
			editedAt: null,
			files: new Set(),
			id: 3,
			members: [{ userId: 11 }],
			name: 'Shared album',
			userId: 22,
			uuid: 'album-shared'
		}
	];

	files = [
		{
			albumIds: new Set(),
			id: 10,
			userId: 11,
			uuid: 'file-attacker'
		},
		{
			albumIds: new Set(),
			id: 20,
			userId: 22,
			uuid: 'file-victim'
		}
	];

	(prisma.albums as any).findFirst = async ({ where }: any) => {
		const album = albums.find(candidate => {
			if (where.uuid !== undefined && candidate.uuid !== where.uuid) return false;
			if (where.userId !== undefined && candidate.userId !== where.userId) return false;

			if (!where.OR) return true;

			return where.OR.some((clause: any) => {
				if (clause.userId === candidate.userId) return true;
				const memberId = clause.members?.some?.userId;
				return memberId !== undefined && candidate.members.some(member => member.userId === memberId);
			});
		});

		return album ? { id: album.id, name: album.name, userId: album.userId } : null;
	};

	(prisma.files as any).findMany = async ({ where }: any) => {
		const matches = files.filter(file => {
			if (where.userId !== undefined && file.userId !== where.userId) return false;
			if (where.uuid?.in && !where.uuid.in.includes(file.uuid)) return false;
			return true;
		});

		return matches.map(file => ({ id: file.id, uuid: file.uuid }));
	};

	(prisma.files as any).update = async ({ where, data }: any) => {
		const file = files.find(
			candidate =>
				(where.id === undefined || candidate.id === where.id) &&
				(where.uuid === undefined || candidate.uuid === where.uuid) &&
				(where.userId === undefined || candidate.userId === where.userId)
		);
		if (!file) throw new Error('File not found');

		const connectId = data.albums?.connect?.id;
		if (connectId !== undefined) file.albumIds.add(connectId);
		const disconnectId = data.albums?.disconnect?.id;
		if (disconnectId !== undefined) file.albumIds.delete(disconnectId);

		return file;
	};

	(prisma.albums as any).update = async ({ where, data }: any) => {
		const album = albums.find(
			candidate =>
				(where.id === undefined || candidate.id === where.id) &&
				(where.uuid === undefined || candidate.uuid === where.uuid)
		);
		if (!album) throw new Error('Album not found');

		if (data.editedAt !== undefined) album.editedAt = data.editedAt;
		return album;
	};
});

after(() => {
	(prisma.albums as any).findFirst = originals.albumsFindFirst;
	(prisma.albums as any).update = originals.albumsUpdate;
	(prisma.files as any).findMany = originals.filesFindMany;
	(prisma.files as any).update = originals.filesUpdate;
});

describe('bulk add files to album authorization (GHSA-6v9f-phq6-c8jf)', () => {
	it("refuses to add an attacker's file to another user's album", async () => {
		const result = await invokeBulkAdd(11, [{ album: 'album-victim', files: ['file-attacker'] }]);

		assert.equal(result.statusCode, 404);
		assert.match(String(result.body), /doesn't exist or the user has no access/i);

		const victimAlbum = albums.find(album => album.uuid === 'album-victim');
		assert.equal(victimAlbum?.files.size, 0);
		assert.equal(victimAlbum?.editedAt, null);
		assert.equal(files.find(file => file.uuid === 'file-attacker')?.albumIds.has(1), false);
	});

	it('still lets a user add their own file to their own album', async () => {
		const result = await invokeBulkAdd(11, [{ album: 'album-attacker', files: ['file-attacker'] }]);

		assert.equal(result.statusCode, 200);
		assert.equal(files.find(file => file.uuid === 'file-attacker')?.albumIds.has(2), true);
		assert.notEqual(albums.find(album => album.uuid === 'album-attacker')?.editedAt, null);
	});

	it('still lets a member add their own file to a shared album', async () => {
		const result = await invokeBulkAdd(11, [{ album: 'album-shared', files: ['file-attacker'] }]);

		assert.equal(result.statusCode, 200);
		assert.equal(files.find(file => file.uuid === 'file-attacker')?.albumIds.has(3), true);
	});
});
