'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { UserSession } from '@/types';
import { Button } from '@/components/ui/button';
import request from '@/lib/request';

export const SessionsManager = () => {
	const [sessions, setSessions] = useState<UserSession[]>([]);
	const [loading, setLoading] = useState(true);

	const load = async () => {
		const { data, error } = await request.get({ url: 'auth/sessions' });
		if (error) {
			toast.error(error);
		} else {
			setSessions(data.sessions ?? []);
		}
		setLoading(false);
	};

	useEffect(() => {
		void load();
	}, []);

	const revoke = async (session: UserSession) => {
		const { error } = await request.delete({ url: `auth/sessions/${session.id}` });
		if (error) {
			toast.error(error);
			return;
		}
		toast.success('Session revoked');
		if (session.current) {
			window.location.assign('/login');
			return;
		}
		await load();
	};

	const revokeOthers = async () => {
		const { error } = await request.post({ url: 'auth/sessions/revoke-others' });
		if (error) {
			toast.error(error);
			return;
		}
		toast.success('Other sessions revoked');
		await load();
	};

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div>
					<h2 className="text-lg font-semibold">Active sessions</h2>
					<p className="text-[0.8rem] text-muted-foreground">
						Sessions expire after 7 days and can be revoked individually.
					</p>
				</div>
				<Button type="button" size="sm" variant="outline" onClick={() => void revokeOthers()}>
					Sign out other sessions
				</Button>
			</div>

			{loading ? (
				<p className="text-sm text-muted-foreground">Loading…</p>
			) : sessions.length === 0 ? (
				<p className="text-sm text-muted-foreground">No active sessions.</p>
			) : (
				sessions.map(session => (
					<div
						key={session.id}
						className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
					>
						<div className="min-w-0">
							<p className="truncate text-sm font-medium">
								{session.current ? 'Current session' : 'Signed-in device'}
							</p>
							<p className="truncate text-xs text-muted-foreground">
								{session.ip || 'Unknown IP'} · {session.userAgent || 'Unknown browser'} · created{' '}
								{new Date(session.createdAt).toLocaleString()}
							</p>
						</div>
						<Button type="button" size="sm" variant="destructive" onClick={() => void revoke(session)}>
							Revoke
						</Button>
					</div>
				))
			)}
		</div>
	);
};
