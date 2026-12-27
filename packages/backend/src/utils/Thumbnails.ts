import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { DeleteObjectsCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import ffmpeg from 'fluent-ffmpeg';
import jetpack from 'fs-jetpack';
import prisma from '@/structures/database.js';
import { SETTINGS } from '@/structures/settings.js';
import { deleteTmpFile } from './File.js';
import { log, logError } from './Logger.js';
import previewUtil from './videoPreview/FragmentPreview.js';

export const imageExtensions = ['.jpg', '.jpeg', '.gif', '.png', '.webp', '.svg', '.ico', '.heic', '.avif'];
export const videoExtensions = ['.webm', '.mp4', '.wmv', '.avi', '.mov', '.mkv', '.mpeg', '.ogv'];

const thumbPath = fileURLToPath(new URL('../../../../uploads/thumbs', import.meta.url));
const videoPreviewPath = fileURLToPath(new URL('../../../../uploads/thumbs/preview', import.meta.url));

const generateThumbnailForImage = async ({
	filename,
	output,
	tmp = false,
	watched = false
}: {
	filename: string;
	output: string;
	tmp?: boolean;
	watched?: boolean;
}) => {
	const filePath = fileURLToPath(
		new URL(`../../../../uploads/${tmp ? 'tmp/' : ''}${watched ? 'live/' : ''}${filename}`, import.meta.url)
	);

	await new Promise((resolve, reject) => {
		ffmpeg(filePath)
			.size('256x?')
			// The output is already named `.webp`, so ffmpeg picks the muxer from the
			// extension. Setting `.format('webp')` explicitly makes fluent-ffmpeg run
			// its `-f` capability check, which reads `ffmpeg -formats`: that output
			// changed layout in ffmpeg 8 and no longer parses, making every thumbnail
			// fail with "Output format webp is not available".
			.output(path.join(thumbPath, output))
			.on('error', error => {
				logError(log, 'Could not generate the image thumbnail', error);
				return reject;
			})
			.on('end', resolve)
			.run();
	});

	if (tmp) await deleteTmpFile(filePath);
};

const generateThumbnailForVideo = async ({
	filename,
	output,
	tmp = false,
	watched = false
}: {
	filename: string;
	output: string;
	tmp?: boolean;
	watched?: boolean;
}) => {
	const filePath = fileURLToPath(
		new URL(`../../../../uploads/${tmp ? 'tmp/' : ''}${watched ? 'live/' : ''}${filename}`, import.meta.url)
	);

	await new Promise((resolve, reject) => {
		ffmpeg(filePath)
			.thumbnail({
				timestamps: [0],
				filename: '%b.webp',
				folder: thumbPath,
				size: '256x?'
			})
			.on('error', error => {
				logError(log, 'Could not generate the video thumbnail', error);
				return reject;
			})
			.on('end', resolve);
	});

	try {
		await previewUtil({
			input: filePath,
			width: 256,
			output: path.join(videoPreviewPath, output)
		});

		if (tmp) await deleteTmpFile(filePath);
	} catch (error) {
		logError(log, 'Could not generate the video preview', error);
	}
};

const storeThumbnailInS3 = async (localPath: string, key: string, contentType: string) => {
	try {
		const body = await jetpack.readAsync(localPath);
		if (!body) return false;
		const { createS3Client } = await import('@/structures/s3.js');
		await createS3Client().send(
			new PutObjectCommand({
				Bucket: SETTINGS.S3Bucket,
				Key: key,
				Body: body,
				ContentType: contentType
			})
		);
		await jetpack.removeAsync(localPath);
		return true;
	} catch (error) {
		logError(log, `Could not store thumbnail ${key} in S3`, error);
		return false;
	}
};

const probeDimensions = async (filePath: string): Promise<{ height: number; width: number } | null> => {
	/* eslint-disable promise/prefer-await-to-callbacks */
	return new Promise(resolve => {
		ffmpeg.ffprobe(filePath, (error, metadata) => {
			if (error) {
				resolve(null);
				return;
			}
			const stream = metadata.streams.find(item => item.width && item.height);
			if (!stream?.width || !stream?.height) {
				resolve(null);
				return;
			}
			resolve({ width: stream.width, height: stream.height });
		});
	});
	/* eslint-enable promise/prefer-await-to-callbacks */
};

export const generateThumbnails = async ({
	filename,
	tmp = false,
	watched = false,
	force = false
}: {
	filename: string;
	force?: boolean;
	tmp?: boolean;
	watched?: boolean;
}) => {
	if (!filename) return null;
	const ext = path.extname(filename).toLowerCase();
	const isImage = imageExtensions.includes(ext);
	const isVideo = videoExtensions.includes(ext);
	if (!isImage && !isVideo) return null;
	if (!SETTINGS.generateThumbnails && !force) return null;

	const output = `${filename.slice(0, -ext.length)}.webp`;
	const previewOutput = `${filename.slice(0, -ext.length)}.webm`;
	const sourcePath = fileURLToPath(
		new URL(`../../../../uploads/${tmp ? 'tmp/' : ''}${watched ? 'live/' : ''}${filename}`, import.meta.url)
	);

	log.debug(`Generating thumbnails for ${filename}`);
	const dimensions = await probeDimensions(sourcePath);

	try {
		if (isImage) await generateThumbnailForImage({ filename, output, tmp, watched });
		else await generateThumbnailForVideo({ filename, output: previewOutput, tmp, watched });

		if (SETTINGS.useNetworkStorage && SETTINGS.S3StoreThumbnails) {
			await storeThumbnailInS3(path.join(thumbPath, output), `thumbnails/${output}`, 'image/webp');
			if (isVideo) {
				await storeThumbnailInS3(
					path.join(videoPreviewPath, previewOutput),
					`thumbnails/preview/${previewOutput}`,
					'video/webm'
				);
			}
		}

		if (dimensions) {
			await prisma.files.updateMany({
				where: { name: filename },
				data: { width: dimensions.width, height: dimensions.height, processingStatus: 'completed' }
			});
		} else {
			await prisma.files.updateMany({
				where: { name: filename, processingStatus: { not: 'completed' } },
				data: { processingStatus: 'completed' }
			});
		}
	} catch (error) {
		logError(log, `Could not generate thumbnails for ${filename}`, error);
		await prisma.files
			.updateMany({ where: { name: filename }, data: { processingStatus: 'failed' } })
			.catch(() => undefined);
	}
	return null;
};

export const getFileThumbnail = (filename: string) => {
	if (!filename) return null;
	const ext = path.extname(filename).toLowerCase();

	const isImage = imageExtensions.includes(ext);
	const isVideo = videoExtensions.includes(ext);

	if (isImage) return { thumb: `${filename.slice(0, -ext.length)}.webp` };
	if (isVideo) {
		return {
			thumb: `${filename.slice(0, -ext.length)}.webp`,
			preview: `${filename.slice(0, -ext.length)}.webm`
		};
	}

	return null;
};

export const removeThumbs = async ({ thumb, preview }: { preview?: string; thumb?: string }) => {
	const keys: string[] = [];
	if (thumb) {
		await jetpack.removeAsync(path.join(thumbPath, thumb));
		keys.push(`thumbnails/${thumb}`);
	}
	if (preview) {
		await jetpack.removeAsync(path.join(videoPreviewPath, preview));
		keys.push(`thumbnails/preview/${preview}`);
	}

	if (keys.length && SETTINGS.useNetworkStorage && SETTINGS.S3StoreThumbnails) {
		try {
			const { createS3Client } = await import('@/structures/s3.js');
			await createS3Client().send(
				new DeleteObjectsCommand({
					Bucket: SETTINGS.S3Bucket,
					Delete: { Objects: keys.map(Key => ({ Key })), Quiet: true }
				})
			);
		} catch (error) {
			logError(log, 'Could not remove thumbnails from S3', error);
		}
	}
};
