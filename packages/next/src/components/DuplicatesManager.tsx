'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import request from '@/lib/request';
import { Button } from '@/components/ui/button';
import { formatBytes } from '@/lib/file';
import { getDate } from '@/lib/time';
import Link from 'next/link';

interface DuplicateGroup {
	hash: string;
	size: number;
	count: number;
	wastedBytes: number;
	files: {
		uuid: string;
		name: string;
		original: string;
		url: string;
		createdAt: string;
	}[];
}

export const DuplicatesManager = () => {
	const [groups, setGroups] = useState<DuplicateGroup[]>([]);
	const [wastedBytes, setWastedBytes] = useState(0);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState<string | null>(null);

	const load = async () => {
		const { data, error } = await request.get({ url: 'files/duplicates' });
		if (error) {
			toast.error(error);
		} else {
			setGroups(data.groups ?? []);
			setWastedBytes(data.wastedBytes ?? 0);
		}
		setLoading(false);
	};

	useEffect(() => {
		void load();
	}, []);

	const removeExtras = async (group: DuplicateGroup) => {
		const extras = group.files.slice(1).map(file => file.uuid);
		if (!extras.length) return;
		// eslint-disable-next-line no-alert
		if (!window.confirm(`Delete ${extras.length} duplicate cop${extras.length === 1 ? 'y' : 'ies'}?`)) {
			return;
		}
		setBusy(group.hash);
		const { error } = await request.post({ url: 'files/delete', body: { files: extras } });
		setBusy(null);
		if (error) {
			toast.error(error);
			return;
		}
		toast.success('Duplicate copies deleted');
		await load();
	};

	return (
		<div className="flex w-full flex-col gap-4 px-2">
			<p className="text-sm text-muted-foreground">
				Up to {formatBytes(wastedBytes)} can be reclaimed by keeping one copy of each duplicate group.
			</p>
			{loading ? (
				<p className="text-sm text-muted-foreground">Loading…</p>
			) : groups.length === 0 ? (
				<p className="text-sm text-muted-foreground">No duplicate files found.</p>
			) : (
				groups.map(group => (
					<div key={`${group.hash}:${group.size}`} className="flex flex-col gap-2 rounded-md border p-4">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<div>
								<p className="text-sm font-medium">
									{group.count} copies · {formatBytes(group.size)} each
								</p>
								<p className="text-xs text-muted-foreground">
									{formatBytes(group.wastedBytes)} reclaimable · hash {group.hash.slice(0, 12)}…
								</p>
							</div>
							<Button
								type="button"
								size="sm"
								variant="destructive"
								disabled={busy === group.hash}
								onClick={() => void removeExtras(group)}
							>
								{busy === group.hash ? 'Deleting…' : 'Keep oldest, delete extras'}
							</Button>
						</div>
						<ul className="flex flex-col gap-1 text-xs">
							{group.files.map((file, index) => (
								<li key={file.uuid} className="flex flex-wrap items-center gap-2">
									<span className="text-muted-foreground">
										{index === 0 ? 'Keep' : 'Duplicate'} · {getDate(file.createdAt)}
									</span>
									<Link href={file.url} target="_blank" className="link">
										{file.original || file.name}
									</Link>
									<span className="font-mono text-muted-foreground">{file.uuid}</span>
								</li>
							))}
						</ul>
					</div>
				))
			)}
		</div>
	);
};
