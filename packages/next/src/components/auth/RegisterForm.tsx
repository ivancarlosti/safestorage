'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { buttonVariants } from '@/styles/button';
import { useRouter } from 'next/navigation';
import request from '@/lib/request';
import { toast } from 'sonner';
import { AltchaWidget } from './AltchaWidget';

export const RegisterForm = ({
	code,
	altchaEnabled = true
}: {
	readonly altchaEnabled?: boolean;
	readonly code?: string;
}) => {
	const router = useRouter();
	const [isLoading, setIsLoading] = useState(false);
	const [altchaPayload, setAltchaPayload] = useState('');
	const [captchaNonce, setCaptchaNonce] = useState(0);

	async function onSubmit(data: FormData) {
		setIsLoading(true);

		const email = data.get('email');
		const password = data.get('password');
		const repassword = data.get('repassword');

		if (password !== repassword) {
			toast.error('Passwords do not match');
			setIsLoading(false);
			return;
		}

		try {
			const obj = {
				url: 'auth/register',
				body: {
					email,
					password,
					altcha: altchaPayload
				}
			};

			if (code) {
				// @ts-expect-error headers dont exist
				obj.headers = {
					invite: code
				};
			}

			const { error } = await request.post(obj);

			if (error) {
				toast.error(error);
				setCaptchaNonce(nonce => nonce + 1);
				return;
			}

			router.push('/login');
		} catch (error: any) {
			toast.error(error);
			setCaptchaNonce(nonce => nonce + 1);
		} finally {
			setIsLoading(false);
		}
	}

	return (
		<div className={cn('grid gap-6')}>
			<form action={onSubmit}>
				{code ? <input type="hidden" name="code" value={code} /> : null}
				<div className="grid gap-2">
					<div className="grid gap-1">
						<Label className="sr-only" htmlFor="email">
							Email
						</Label>
						<Input
							id="email"
							name="email"
							placeholder="Email"
							type="email"
							autoCapitalize="none"
							autoComplete="email"
							autoCorrect="off"
							readOnly={isLoading}
							required
						/>
					</div>
					<div className="grid gap-1">
						<Label className="sr-only" htmlFor="password">
							Password
						</Label>
						<Input
							id="password"
							name="password"
							placeholder="Password (12+ characters)"
							type="password"
							autoCapitalize="none"
							autoComplete="new-password"
							autoCorrect="off"
							minLength={12}
							readOnly={isLoading}
							required
						/>
					</div>
					<div className="grid gap-1">
						<Label className="sr-only" htmlFor="repassword">
							Repeat password
						</Label>
						<Input
							id="repassword"
							name="repassword"
							placeholder="Repeat password"
							type="password"
							autoCapitalize="none"
							autoComplete="new-password"
							autoCorrect="off"
							minLength={12}
							readOnly={isLoading}
							required
						/>
					</div>
					<AltchaWidget enabled={altchaEnabled} onPayload={setAltchaPayload} resetKey={captchaNonce} />
					<button
						type="submit"
						className={cn(buttonVariants())}
						disabled={isLoading || (altchaEnabled && !altchaPayload)}
					>
						{isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
						Register
					</button>
				</div>
			</form>
		</div>
	);
};
