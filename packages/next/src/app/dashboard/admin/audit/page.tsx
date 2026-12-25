import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { DashboardHeader } from '@/components/DashboardHeader';
import request from '@/lib/request';
import type { AuditLog } from '@/types';

export const metadata: Metadata = {
	title: 'Dashboard - Admin - Audit log'
};

export default async function DashboardAdminAuditPage({
	searchParams
}: {
	readonly searchParams: Promise<{ action?: string; limit?: string; page?: string; search?: string }>;
}) {
	const params = await searchParams;
	const cookiesStore = await cookies();
	const token = cookiesStore.get('token')?.value;
	if (!token) redirect('/');

	const page = Math.max(1, Number(params.page ?? 1) || 1);
	const query: Record<string, string | number> = { page, limit: 50 };
	if (params.search) query.search = params.search;
	if (params.action) query.action = params.action;

	const {
		data: response,
		error,
		status
	} = await request.get({
		url: 'audit-logs',
		query,
		headers: { authorization: `Bearer ${token}` }
	});

	if (error && status === 401) redirect('/login');

	const logs = (response?.logs ?? []) as AuditLog[];
	const count = Number(response?.count ?? 0);

	return (
		<>
			<DashboardHeader
				title="Audit log"
				subtitle="Administrative and security actions"
				breadcrumbs={[
					{ name: 'Admin', url: '/dashboard/admin' },
					{ name: 'Audit log', url: '/dashboard/admin/audit' }
				]}
			/>
			<div className="px-2 w-full flex flex-col gap-4">
				<form className="flex flex-wrap items-end gap-2" method="get">
					<label className="flex flex-col gap-1 text-sm">
						Search
						<input
							name="search"
							defaultValue={params.search ?? ''}
							placeholder="user, target, action"
							className="h-10 rounded-md border bg-background px-3 text-sm"
						/>
					</label>
					<label className="flex flex-col gap-1 text-sm">
						Action
						<input
							name="action"
							defaultValue={params.action ?? ''}
							placeholder="auth.login"
							className="h-10 rounded-md border bg-background px-3 text-sm"
						/>
					</label>
					<button type="submit" className="h-10 rounded-md border px-4 text-sm hover:bg-accent">
						Filter
					</button>
					<span className="ml-auto text-sm text-muted-foreground">{count} entries</span>
				</form>

				<div className="w-full overflow-x-auto rounded-md border">
					<table className="w-full text-left text-sm">
						<thead className="border-b bg-muted/40">
							<tr>
								<th className="p-2 font-medium">Time</th>
								<th className="p-2 font-medium">Actor</th>
								<th className="p-2 font-medium">Action</th>
								<th className="p-2 font-medium">Target</th>
								<th className="p-2 font-medium">IP</th>
								<th className="p-2 font-medium">Details</th>
							</tr>
						</thead>
						<tbody>
							{logs.length === 0 ? (
								<tr>
									<td colSpan={6} className="p-4 text-center text-muted-foreground">
										No audit entries.
									</td>
								</tr>
							) : (
								logs.map(log => (
									<tr key={log.uuid} className="border-b last:border-0 align-top">
										<td className="whitespace-nowrap p-2">
											{new Date(log.createdAt).toLocaleString()}
										</td>
										<td className="p-2">
											<div>
												{log.actor?.username ??
													(log.actorUserId ? `#${log.actorUserId}` : 'system')}
											</div>
											<div className="text-xs text-muted-foreground">
												{log.actorAuthMethod}
												{log.apiKey ? ` · ${log.apiKey.name || log.apiKey.start}` : ''}
											</div>
										</td>
										<td className="p-2 font-mono text-xs">{log.action}</td>
										<td className="p-2 text-xs">
											{log.targetType ?? ''}
											{log.targetUuid ? ` · ${log.targetUuid}` : ''}
										</td>
										<td className="p-2 text-xs">{log.requestIp ?? ''}</td>
										<td className="max-w-[24rem] p-2 text-xs break-all text-muted-foreground">
											{log.metadata ? JSON.stringify(log.metadata) : ''}
										</td>
									</tr>
								))
							)}
						</tbody>
					</table>
				</div>
			</div>
		</>
	);
}
