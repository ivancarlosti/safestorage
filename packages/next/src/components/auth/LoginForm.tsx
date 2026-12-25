'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSetAtom } from 'jotai';
import { Loader2 } from 'lucide-react';
import { currentUserAtom } from '@/lib/atoms/currentUser';
import { cn, debug } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { buttonVariants } from '@/styles/button';
import request from '@/lib/request';
import { toast } from 'sonner';
import { AltchaWidget } from './AltchaWidget';

export const LoginForm = ({ altchaEnabled }: { readonly altchaEnabled?: boolean | undefined }) => {
	const router = useRouter();
	const [isLoading, setIsLoading] = useState<boolean>(false);
	const [altchaPayload, setAltchaPayload] = useState<string>('');
	const [captchaNonce, setCaptchaNonce] = useState<number>(0);
	const [twoFactorRequired, setTwoFactorRequired] = useState<boolean>(false);
	const [twoFactorToken, setTwoFactorToken] = useState<string>('');
	const setCurrentUser = useSetAtom(currentUserAtom);

	const captchaEnabled = altchaEnabled !== false;

	async function onSubmit(data: FormData) {
		setIsLoading(true);

		try {
			const body: Record<string, string> = {
				email: data.get('email') as string,
				password: data.get('password') as string
			};
			if (twoFactorRequired && !twoFactorToken) {
				toast.error('The two-factor sign-in expired, please submit your password again');
				setTwoFactorRequired(false);
				setCaptchaNonce(nonce => nonce + 1);
				return;
			}
			if (twoFactorRequired) {
				body.twoFactorToken = twoFactorToken;
				body.code = (data.get('code') as string | null) ?? '';
			} else {
				body.altcha = altchaPayload;
			}

			const { data: response, error } = await request.post({
				url: 'auth/login',
				body
			});

			if (error) {
				toast.error(error);
				if (!twoFactorRequired) setCaptchaNonce(nonce => nonce + 1);
				return;
			}

			if (response.twoFactorRequired) {
				setTwoFactorRequired(true);
				setTwoFactorToken(response.twoFactorToken ?? '');
				return;
			}

			setCurrentUser(response.user);
			router.push('/dashboard');
		} catch (error: any) {
			toast.error(error);
			debug('Login failed', error instanceof Error ? error.message : error);
			if (!twoFactorRequired) setCaptchaNonce(nonce => nonce + 1);
		} finally {
			setIsLoading(false);
		}
	}

	return (
		<div className={cn('grid gap-6')}>
			<form action={onSubmit}>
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
							placeholder="Password"
							type="password"
							autoCapitalize="none"
							autoComplete="current-password"
							autoCorrect="off"
							readOnly={isLoading}
							required
						/>
					</div>
					{twoFactorRequired ? (
						<div className="grid gap-1">
							<Label htmlFor="code">Authenticator or recovery code</Label>
							<Input
								id="code"
								name="code"
								placeholder="123456 or XXXX-XXXX"
								autoComplete="one-time-code"
								inputMode="text"
								readOnly={isLoading}
								required
							/>
						</div>
					) : (
						<AltchaWidget enabled={captchaEnabled} onPayload={setAltchaPayload} resetKey={captchaNonce} />
					)}
					<button
						type="submit"
						className={cn(buttonVariants())}
						disabled={isLoading || (!twoFactorRequired && captchaEnabled && !altchaPayload)}
					>
						{isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
						{twoFactorRequired ? 'Verify code' : 'Sign In'}
					</button>
					{twoFactorRequired ? (
						<button
							type="button"
							className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }))}
							onClick={() => {
								setTwoFactorRequired(false);
								setTwoFactorToken('');
								setCaptchaNonce(nonce => nonce + 1);
							}}
						>
							Start over
						</button>
					) : null}
				</div>
			</form>
		</div>
	);
};
