'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import request from '@/lib/request';

interface SetupData {
	secret: string;
	otpauthUri: string;
	qrCode: string;
}

export const TwoFactorSettings = () => {
	const [enabled, setEnabled] = useState<boolean | null>(null);
	const [setup, setSetup] = useState<SetupData | null>(null);
	const [code, setCode] = useState('');
	const [disableCode, setDisableCode] = useState('');
	const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		void (async () => {
			const { data, error } = await request.get({ url: 'auth/two-factor' });
			if (error) {
				setEnabled(false);
				return;
			}
			setEnabled(Boolean(data.enabled));
		})();
	}, []);

	const startSetup = async () => {
		setBusy(true);
		const { data, error } = await request.post({ url: 'auth/two-factor/setup' });
		setBusy(false);
		if (error) {
			toast.error(error);
			return;
		}
		setSetup({ secret: data.secret, otpauthUri: data.otpauthUri, qrCode: data.qrCode });
	};

	const confirmSetup = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setBusy(true);
		const { data, error } = await request.post({
			url: 'auth/two-factor/confirm',
			body: { code }
		});
		setBusy(false);
		if (error) {
			toast.error(error);
			return;
		}
		setSetup(null);
		setCode('');
		setEnabled(true);
		setRecoveryCodes(data.recoveryCodes ?? []);
		toast.success('Two-factor authentication enabled');
	};

	const disable = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setBusy(true);
		const { error } = await request.post({
			url: 'auth/two-factor/disable',
			body: { code: disableCode }
		});
		setBusy(false);
		if (error) {
			toast.error(error);
			return;
		}
		setDisableCode('');
		setEnabled(false);
		toast.success('Two-factor authentication disabled');
	};

	return (
		<div className="flex flex-col gap-3">
			<div>
				<h2 className="text-lg font-semibold">Two-factor authentication</h2>
				<p className="text-[0.8rem] text-muted-foreground">
					Adds an authenticator app step to local password sign-ins. Keycloak/OIDC sign-ins are authenticated
					by your identity provider and bypass this local second factor.
				</p>
			</div>

			{enabled === null ? (
				<p className="text-sm text-muted-foreground">Loading…</p>
			) : enabled ? (
				<>
					<p className="text-sm text-green-400">Two-factor authentication is enabled.</p>
					<form onSubmit={disable} className="flex flex-wrap items-end gap-2">
						<div className="grid gap-1">
							<Label htmlFor="disable-2fa-code">Authenticator or recovery code to disable</Label>
							<Input
								id="disable-2fa-code"
								value={disableCode}
								onChange={event => setDisableCode(event.target.value)}
								placeholder="123456 or XXXX-XXXX"
								required
							/>
						</div>
						<Button type="submit" variant="destructive" disabled={busy}>
							Disable 2FA
						</Button>
					</form>
				</>
			) : setup ? (
				<div className="flex flex-col gap-3 rounded-md border p-4">
					<p className="text-sm">
						Scan this QR code with your authenticator app, or enter the secret manually.
					</p>
					<img src={setup.qrCode} alt="Two-factor QR code" className="h-64 w-64 bg-white p-2" />
					<code className="text-xs break-all">{setup.secret}</code>
					<form onSubmit={confirmSetup} className="flex flex-wrap items-end gap-2">
						<div className="grid gap-1">
							<Label htmlFor="confirm-2fa-code">Code from the authenticator</Label>
							<Input
								id="confirm-2fa-code"
								value={code}
								onChange={event => setCode(event.target.value)}
								placeholder="123456"
								inputMode="numeric"
								autoComplete="one-time-code"
								required
							/>
						</div>
						<Button type="submit" disabled={busy}>
							Confirm and enable
						</Button>
						<Button type="button" variant="ghost" onClick={() => setSetup(null)}>
							Cancel
						</Button>
					</form>
				</div>
			) : (
				<Button type="button" className="w-max" onClick={() => void startSetup()} disabled={busy}>
					Set up authenticator app
				</Button>
			)}

			{recoveryCodes.length > 0 ? (
				<div className="rounded-md border border-amber-500/50 bg-amber-500/10 p-4">
					<p className="mb-2 text-sm font-medium">
						Save these one-time recovery codes. They are shown only once:
					</p>
					<div className="grid grid-cols-2 gap-1 font-mono text-xs sm:grid-cols-5">
						{recoveryCodes.map(recoveryCode => (
							<span key={recoveryCode}>{recoveryCode}</span>
						))}
					</div>
					<Button
						type="button"
						size="sm"
						variant="outline"
						className="mt-2"
						onClick={() => {
							void navigator.clipboard.writeText(recoveryCodes.join('\n'));
							toast.success('Copied');
						}}
					>
						Copy codes
					</Button>
				</div>
			) : null}
		</div>
	);
};
