'use client';

import { useEffect, useRef } from 'react';

interface AltchaWidgetProps {
	readonly enabled: boolean;
	readonly onPayload: (payload: string) => void;
	readonly resetKey?: number;
}

/*
	Self-hosted ALTCHA proof-of-work widget. The component bundle is imported
	only in the browser and the challenge is served by our own API at
	`/api/captcha/challenge`; no Google/Cloudflare script or tracking is loaded.
*/
export const AltchaWidget = ({ enabled, onPayload, resetKey = 0 }: AltchaWidgetProps) => {
	const container = useRef<HTMLDivElement>(null);
	const onPayloadRef = useRef(onPayload);

	useEffect(() => {
		onPayloadRef.current = onPayload;
	}, [onPayload]);

	useEffect(() => {
		if (!enabled) return;
		let cancelled = false;
		let widget: HTMLElement | null = null;
		const node = container.current;

		const setup = async () => {
			try {
				await import('altcha');
			} catch {
				onPayloadRef.current('');
				return;
			}
			if (cancelled || !node) return;

			const element = document.createElement('altcha-widget');
			element.setAttribute('challenge', '/api/captcha/challenge');
			element.setAttribute('name', 'altcha');
			element.setAttribute('display', 'standard');
			element.setAttribute('language', 'en');
			element.addEventListener('statechange', event => {
				const detail = (event as CustomEvent<{ payload?: string | null; state?: string }>).detail;
				if (detail?.state === 'verified' && detail.payload) {
					onPayloadRef.current(detail.payload);
				} else {
					onPayloadRef.current('');
				}
			});

			node.replaceChildren(element);
			widget = element;
		};

		void setup();

		return () => {
			cancelled = true;
			widget?.remove();
			node?.replaceChildren();
			onPayloadRef.current('');
		};
	}, [enabled, resetKey]);

	if (!enabled) return null;

	return <div ref={container} className="flex justify-center" />;
};
