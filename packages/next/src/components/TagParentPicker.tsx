'use client';

import { useEffect, useState } from 'react';
import type { Tag } from '@/types';
import request from '@/lib/request';
import { Label } from '@/components/ui/label';

export const TagParentPicker = () => {
	const [tags, setTags] = useState<Tag[]>([]);

	useEffect(() => {
		void (async () => {
			const { data } = await request.get({ url: 'tags', query: { limit: 9999 } });
			if (data?.tags) setTags(data.tags as Tag[]);
		})();
	}, []);

	if (!tags.length) return null;

	return (
		<div className="grid gap-1">
			<Label>Parent tags (optional)</Label>
			<div className="max-h-40 overflow-y-auto rounded-md border p-2 text-sm">
				{tags.map(tag => (
					<label key={tag.uuid} className="flex items-center gap-2 py-0.5">
						<input type="checkbox" name="parentUuids" value={tag.uuid} />
						{tag.name}
					</label>
				))}
			</div>
			<p className="text-xs text-muted-foreground">
				Files in the new tag will also show up when filtering by its parent tags.
			</p>
		</div>
	);
};
