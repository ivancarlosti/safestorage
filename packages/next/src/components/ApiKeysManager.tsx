'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import type { ApiKey } from '@/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import request from '@/lib/request';

const SCOPE_OPTIONS: { label: string; value: string }[] = [
	{ label: 'Full access (all scopes)', value: '*' },
	{ label: 'Read files', value: 'files:read' },
	{ label: 'Manage files', value: 'files:write' },
	{ label: 'Upload files', value: 'files:upload' },
	{ label: 'Read albums', value: 'albums:read' },
	{ label: 'Manage albums', value: 'albums:write' },
	{ label: 'Read tags', value: 'tags:read' },
	{ label: 'Manage tags', value: 'tags:write' },
	{ label: 'Read admin data', value: 'admin:read' },
	{ label: 'Manage admin settings/data', value: 'admin:write' }
];

export const ApiKeysManager = () => {
	const [keys, setKeys] = useState<ApiKey[]>([]);
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);
	const [name, setName] = useState('');
	const [expiresInDays, setExpiresInDays] = useState('');
	const [selectedScopes, setSelectedScopes] = useState<string[]>(['*']);
	const [plainTextKey, setPlainTextKey] = useState('');

	const load = async () => {
		const { data, error } = await request.get({ url: 'auth/apikeys' });
		if (error) {
			toast.error(error);
		} else {
			setKeys(data.apiKeys ?? []);
		}
		setLoading(false);
	};

	useEffect(() => {
		void load();
	}, []);

	const toggleScope = (scope: string) => {
		setSelectedScopes(current => {
			if (scope === '*') return ['*'];
			const withoutFull = current.filter(item => item !== '*');
			return withoutFull.includes(scope) ? withoutFull.filter(item => item !== scope) : [...withoutFull, scope];
		});
	};

	const createKey = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setCreating(true);
		const { data, error } = await request.post({
			url: 'auth/apikeys',
			body: {
				name: name.trim() || 'API key',
				expiresInDays: expiresInDays ? Number(expiresInDays) : null,
				permissions: selectedScopes.length ? selectedScopes : ['*']
			}
		});
		setCreating(false);
		if (error) {
			toast.error(error);
			return;
		}
		setPlainTextKey(data.apiKey);
		setName('');
		setExpiresInDays('');
		setSelectedScopes(['*']);
		toast.success('API key created. Copy it now: it will not be shown again.');
		await load();
	};

	const toggleEnabled = async (key: ApiKey) => {
		const { error } = await request.post({
			url: `auth/apikeys/${key.uuid}/edit`,
			body: { enabled: !key.enabled }
		});
		if (error) {
			toast.error(error);
			return;
		}
		await load();
	};

	const deleteKey = async (key: ApiKey) => {
		// eslint-disable-next-line no-alert
		if (!window.confirm(`Delete API key "${key.name || key.start}"?`)) return;
		const { error } = await request.delete({ url: `auth/apikeys/${key.uuid}` });
		if (error) {
			toast.error(error);
			return;
		}
		toast.success('API key deleted');
		await load();
	};

	return (
		<div className="flex flex-col gap-4">
			<div>
				<h2 className="text-lg font-semibold">API keys</h2>
				<p className="text-[0.8rem] text-muted-foreground">
					Keys are hashed at rest and only shown once. Scope them to what a script needs and set an expiry
					when possible.
				</p>
			</div>

			<form onSubmit={createKey} className="grid gap-3 rounded-md border p-4">
				<div className="grid gap-2 sm:grid-cols-2">
					<div className="grid gap-1">
						<Label htmlFor="apikey-name">Name</Label>
						<Input
							id="apikey-name"
							value={name}
							onChange={event => setName(event.target.value)}
							placeholder="ShareX, CI, mobile…"
							maxLength={255}
						/>
					</div>
					<div className="grid gap-1">
						<Label htmlFor="apikey-expiry">Expires in days (optional)</Label>
						<Input
							id="apikey-expiry"
							type="number"
							min={1}
							max={3650}
							value={expiresInDays}
							onChange={event => setExpiresInDays(event.target.value)}
							placeholder="Leave empty for no expiry"
						/>
					</div>
				</div>
				<div className="grid gap-2">
					<Label>Scopes</Label>
					<div className="grid gap-1 sm:grid-cols-2">
						{SCOPE_OPTIONS.map(option => (
							<label key={option.value} className="flex items-center gap-2 text-sm">
								<input
									type="checkbox"
									checked={selectedScopes.includes(option.value)}
									onChange={() => toggleScope(option.value)}
								/>
								{option.label}
							</label>
						))}
					</div>
				</div>
				<Button type="submit" disabled={creating} className="w-max">
					{creating ? 'Creating…' : 'Create API key'}
				</Button>
			</form>

			{plainTextKey ? (
				<div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-4">
					<p className="mb-2 text-sm font-medium">Copy this key now. It will not be shown again:</p>
					<code className="block overflow-x-auto rounded bg-background p-2 text-xs">{plainTextKey}</code>
					<div className="mt-2 flex gap-2">
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => {
								void navigator.clipboard.writeText(plainTextKey);
								toast.success('Copied');
							}}
						>
							Copy
						</Button>
						<Button type="button" size="sm" variant="ghost" onClick={() => setPlainTextKey('')}>
							Dismiss
						</Button>
					</div>
				</div>
			) : null}

			<div className="flex flex-col gap-2">
				{loading ? (
					<p className="text-sm text-muted-foreground">Loading…</p>
				) : keys.length === 0 ? (
					<p className="text-sm text-muted-foreground">No API keys yet.</p>
				) : (
					keys.map(key => (
						<div key={key.uuid} className="flex flex-col gap-1 rounded-md border p-3">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<div>
									<p className="font-medium">
										{key.name || 'API key'}{' '}
										<span className="font-mono text-xs text-muted-foreground">{key.start}…</span>
									</p>
									<p className="text-xs text-muted-foreground">
										Scopes: {key.permissions.join(', ')}
										{key.expiresAt ? ` · Expires ${new Date(key.expiresAt).toLocaleString()}` : ''}
										{key.lastUsedAt
											? ` · Last used ${new Date(key.lastUsedAt).toLocaleString()}`
											: ''}
										{key.enabled ? '' : ' · Disabled'}
									</p>
								</div>
								<div className="flex gap-2">
									<Button
										type="button"
										size="sm"
										variant="outline"
										onClick={() => void toggleEnabled(key)}
									>
										{key.enabled ? 'Disable' : 'Enable'}
									</Button>
									<Button
										type="button"
										size="sm"
										variant="destructive"
										onClick={() => void deleteKey(key)}
									>
										Delete
									</Button>
								</div>
							</div>
						</div>
					))
				)}
			</div>
		</div>
	);
};
