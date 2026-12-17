/* eslint-disable react/no-unknown-property */
import { ImageResponse } from 'next/og';
import fetchRequest from '@/lib/request';
import { SafeStorageDefaultLogo } from '@/components/svg/SafeStorageLogo';

export const runtime = 'nodejs';

const size = {
	width: 1200,
	height: 630
};

const getFontSans = async () => {
	const response = await fetch(new URL('@/assets/fonts/CalSans-SemiBold.ttf', import.meta.url));
	return response.arrayBuffer();
};

const getFontInter = async () => {
	const response = await fetch(new URL('@/assets/fonts/Inter-ExtraLight.ttf', import.meta.url));
	return response.arrayBuffer();
};

export async function GET(request: Request) {
	const url = new URL(request.url);
	const section = url.searchParams.get('section') ?? null;

	const { data, error } = await fetchRequest.get({
		url: 'settings',
		options: {
			next: {
				tags: ['settings']
			}
		}
	});

	if (error) {
		// A route handler must return a Response, so an ImageResponse cannot be
		// produced here: answer with a 500 instead.
		return new Response('Failed to load settings', { status: 500 });
	}

	return new ImageResponse(
		<div tw="flex flex-col w-full h-full items-center justify-center relative">
			{data.backgroundImageURL ? (
				<div
					style={{
						backgroundImage: `url(${data.backgroundImageURL})`,
						position: 'absolute',
						backgroundRepeat: 'no-repeat',
						backgroundPosition: 'center',
						backgroundSize: 'cover',
						backgroundColor: '#030711',
						width: '100%',
						height: '100%'
					}}
				/>
			) : (
				<div
					tw="flex"
					style={{
						position: 'absolute',
						backgroundColor: '#030711',
						width: '100%',
						height: '100%',
						padding: '4rem'
					}}
				>
					<div
						style={{
							width: '100%',
							height: '100%',
							backgroundImage:
								"url(\"data:image/svg+xml,%3csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32' width='16' height='16' fill='none'%3e%3ccircle fill='%23262626' id='pattern-circle' cx='10' cy='10' r='2.5'%3e%3c/circle%3e%3c/svg%3e\")",
							backgroundRepeat: 'repeat'
						}}
					/>
				</div>
			)}
			{section ? (
				<div tw="flex absolute bottom-12 left-12 items-center">
					{data.logoURL ? (
						<picture>
							<img tw="w-44 h-44" src={data.logoURL} />
						</picture>
					) : (
						// Square, like the mark itself: the old art was 234x245, so a
						// non-square box would now letterbox it.
						<SafeStorageDefaultLogo width="175px" height="175px" />
					)}

					<h1
						tw="text-[100px] text-white ml-6"
						style={{
							fontFamily: 'CalSans'
						}}
					>
						{data.serviceName}
					</h1>
					<h2 tw="text-[100px] text-white ml-4 pt-6 tracking-tighter" style={{ fontFamily: 'Inter' }}>
						{section?.split('-').join(' ')}
					</h2>
				</div>
			) : (
				<div tw="flex w-full justify-center items-center flex-col">
					{data.logoURL ? (
						<picture tw="mt-4">
							<img tw="w-52 h-52" src={data.logoURL} />
						</picture>
					) : (
						<picture tw="mt-4">
							{/* Same square box as the `w-52 h-52` custom-logo sibling above. */}
							<SafeStorageDefaultLogo width="208px" height="208px" />
						</picture>
					)}
					<h1 tw="text-[100px] text-white" style={{ fontFamily: 'CalSans' }}>
						{data.serviceName}
					</h1>
				</div>
			)}
		</div>,
		{
			...size,
			fonts: [
				{
					name: 'CalSans',
					data: await getFontSans(),
					style: 'normal'
				},
				{
					name: 'Inter',
					data: await getFontInter(),
					style: 'normal'
				}
			]
		}
	);
}
