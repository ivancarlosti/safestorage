import prisma from '@/structures/database.js';

/*
	Returns the tag id plus every descendant tag id owned by the user. The
	relation graph is small per user, so it is loaded once and traversed in
	memory with a visited set (which also protects against a bad cycle inserted
	outside the API).
*/
export const getTagWithDescendantIds = async (userId: number, tagUuid: string) => {
	const root = await prisma.tags.findFirst({
		where: { uuid: tagUuid, userId },
		select: { id: true, name: true }
	});
	if (!root) return null;

	const relations = await prisma.tagRelations.findMany({
		where: { parent: { userId } },
		select: { parentId: true, childId: true }
	});

	const byParent = new Map<number, number[]>();
	for (const relation of relations) {
		const list = byParent.get(relation.parentId) ?? [];
		list.push(relation.childId);
		byParent.set(relation.parentId, list);
	}

	const ids = new Set<number>([root.id]);
	const queue = [root.id];
	while (queue.length) {
		const current = queue.shift()!;
		for (const child of byParent.get(current) ?? []) {
			if (ids.has(child)) continue;
			ids.add(child);
			queue.push(child);
		}
	}

	return { id: root.id, name: root.name, ids: [...ids] };
};
