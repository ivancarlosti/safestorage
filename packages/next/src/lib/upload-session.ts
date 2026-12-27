'use client';

import { getUploadContentType } from './file';

interface StoredUploadSession {
	uuid: string;
	sessionToken?: string;
	chunkSize: number;
	totalChunks: number;
	expiresAt: number;
	albumUuid?: string;
	albumLink?: string;
}

interface SessionStatus {
	uuid: string;
	chunkSize: number;
	totalChunks: number;
	status: string;
	uploadedChunks: number[];
	expiresAt: string;
	result?: { url?: string } & Record<string, unknown>;
}

const storageKey = (file: File, albumUuid?: string, albumLink?: string) =>
	`safestorage-upload:${file.name}:${file.size}:${file.lastModified}:${albumUuid ?? ''}:${albumLink ?? ''}`;

const readStored = (key: string): StoredUploadSession | null => {
	try {
		const raw = localStorage.getItem(key);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as StoredUploadSession;
		if (!parsed.uuid || !parsed.expiresAt || parsed.expiresAt <= Date.now()) {
			localStorage.removeItem(key);
			return null;
		}
		return parsed;
	} catch {
		return null;
	}
};

const writeStored = (key: string, session: StoredUploadSession) => {
	try {
		localStorage.setItem(key, JSON.stringify(session));
	} catch {
		// Private browsing or a full storage quota: the upload still works in memory.
	}
};

const clearStored = (key: string) => {
	try {
		localStorage.removeItem(key);
	} catch {
		// ignore
	}
};

const sessionHeaders = (sessionToken?: string): Record<string, string> => ({
	...(sessionToken ? { 'X-Upload-Session-Token': sessionToken } : {})
});

const fetchJson = async (url: string, init: RequestInit) => {
	const response = await fetch(url, { credentials: 'include', ...init });
	let body: any = null;
	try {
		body = await response.json();
	} catch {
		// non-JSON response
	}
	if (!response.ok) {
		const error = new Error(body?.message ?? `Request failed with status ${response.status}`);
		(error as Error & { status?: number }).status = response.status;
		throw error;
	}
	return body;
};

const putChunk = (url: string, chunk: Blob, sessionToken: string | undefined, onProgress: (loaded: number) => void) =>
	new Promise<void>((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open('PUT', url);
		xhr.withCredentials = true;
		xhr.setRequestHeader('Content-Type', 'application/octet-stream');
		if (sessionToken) xhr.setRequestHeader('X-Upload-Session-Token', sessionToken);

		xhr.upload.addEventListener('progress', event => {
			if (event.lengthComputable) onProgress(event.loaded);
		});
		xhr.addEventListener('load', () => {
			if (xhr.status >= 200 && xhr.status < 300) {
				onProgress(chunk.size);
				resolve();
				return;
			}
			let message = `Chunk upload failed with status ${xhr.status}`;
			try {
				const parsed = JSON.parse(xhr.responseText) as { message?: string };
				if (parsed.message) message = parsed.message;
			} catch {
				// keep status message
			}
			reject(Object.assign(new Error(message), { status: xhr.status }));
		});
		xhr.addEventListener('error', () => reject(new Error('Network error while sending an upload chunk')));
		xhr.addEventListener('abort', () => reject(new Error('Chunk upload was aborted')));
		xhr.send(chunk);
	});

export const uploadFileWithSession = async ({
	file,
	albumUuid,
	albumLink,
	onProgress,
	onSession
}: {
	albumLink?: string | undefined;
	albumUuid?: string | undefined;
	file: File;
	onProgress?: ((progress: number, bytesSent: number) => void) | undefined;
	onSession?: ((uuid: string) => void) | undefined;
}) => {
	const key = storageKey(file, albumUuid, albumLink);
	let stored = readStored(key);
	let status: SessionStatus | null = null;

	if (stored) {
		try {
			status = (await fetchJson(`/api/upload/sessions/${stored.uuid}`, {
				method: 'GET',
				headers: sessionHeaders(stored.sessionToken)
			})) as SessionStatus;
		} catch (error: any) {
			if (error?.status === 404 || error?.status === 410) {
				clearStored(key);
				stored = null;
			} else {
				throw error;
			}
		}
	}

	if (!status) {
		const created = (await fetchJson('/api/upload/sessions', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				albumuuid: albumUuid ?? '',
				albumlink: albumLink ?? ''
			},
			body: JSON.stringify({
				name: file.name,
				size: file.size,
				type: getUploadContentType(file)
			})
		})) as StoredUploadSession & { sessionToken?: string; expiresAt: string };

		stored = {
			uuid: created.uuid,
			...(created.sessionToken ? { sessionToken: created.sessionToken } : {}),
			chunkSize: created.chunkSize,
			totalChunks: created.totalChunks,
			expiresAt: new Date(created.expiresAt).getTime(),
			...(albumUuid ? { albumUuid } : {}),
			...(albumLink ? { albumLink } : {})
		};
		writeStored(key, stored);
		status = {
			uuid: created.uuid,
			chunkSize: created.chunkSize,
			totalChunks: created.totalChunks,
			status: 'uploading',
			uploadedChunks: [],
			expiresAt: created.expiresAt
		};
	}

	onSession?.(status.uuid);

	if (status.status === 'completed' && status.result) {
		clearStored(key);
		onProgress?.(100, file.size);
		return status.result;
	}

	const uploaded = new Set(status.uploadedChunks ?? []);
	const chunkSize = status.chunkSize;
	const totalChunks = status.totalChunks;
	const progressByChunk = new Map<number, number>();
	const chunkBytes = (index: number) => {
		const start = (index - 1) * chunkSize;
		return Math.max(0, Math.min(file.size, start + chunkSize) - start);
	};
	for (const index of uploaded) progressByChunk.set(index, chunkBytes(index));

	const report = () => {
		const sent = [...progressByChunk.values()].reduce((total, value) => total + value, 0);
		const progress = file.size > 0 ? Math.min(100, Math.round((sent / file.size) * 100)) : 0;
		onProgress?.(progress, Math.min(sent, file.size));
	};
	report();

	const missing: number[] = [];
	for (let index = 1; index <= totalChunks; index++) {
		if (!uploaded.has(index)) missing.push(index);
	}

	const uploadOne = async (index: number) => {
		const start = (index - 1) * chunkSize;
		const blob = file.slice(start, Math.min(start + chunkSize, file.size));
		let lastError: Error | null = null;
		for (let attempt = 1; attempt <= 3; attempt++) {
			try {
				// eslint-disable-next-line no-await-in-loop
				await putChunk(
					`/api/upload/sessions/${status!.uuid}/chunks/${index}`,
					blob,
					stored?.sessionToken,
					loaded => {
						progressByChunk.set(index, Math.min(loaded, blob.size));
						report();
					}
				);
				progressByChunk.set(index, blob.size);
				report();
				return;
			} catch (error: any) {
				lastError = error as Error;
				if (attempt < 3) {
					// eslint-disable-next-line no-await-in-loop
					await new Promise(resolve => setTimeout(resolve, 2000 * attempt));
				}
			}
		}
		throw lastError ?? new Error(`Could not upload chunk ${index}`);
	};

	let next = 0;
	const worker = async () => {
		for (;;) {
			const index = missing[next++];
			if (index === undefined) return;
			// eslint-disable-next-line no-await-in-loop
			await uploadOne(index);
		}
	};
	await Promise.all(Array.from({ length: Math.min(2, missing.length || 1) }, async () => worker()));

	const completed = await fetchJson(`/api/upload/sessions/${status.uuid}/complete`, {
		method: 'POST',
		headers: sessionHeaders(stored?.sessionToken)
	});
	clearStored(key);
	onProgress?.(100, file.size);
	return completed;
};
