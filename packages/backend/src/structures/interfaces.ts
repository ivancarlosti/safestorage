import type { FastifyRequest } from 'fastify';

export interface RequestUser {
	apiKey?: string | null | undefined;
	apiKeyId?: number;
	authMethod?: 'apiKey' | 'session' | 'system';
	id: number;
	passwordEditedAt: Date | null;
	sessionId?: number;
	roles: {
		name: string;
	}[];
	username: string;
	uuid: string;
}

export interface RequestWithUser extends FastifyRequest {
	user: RequestUser;
	sessionId?: number;
	sessionToken?: string;
}

export interface RequestWithOptionalUser extends FastifyRequest {
	user?: RequestUser;
}

export interface User {
	createdAt: string;
	editedAt: string;
	enabled: boolean;
	id: number;
	password: string;
	passwordEditedAt: string;
	roles: {
		name: string;
	}[];
	username: string;
	uuid: string;
}

export interface FileInProgress {
	extension: string;
	field?: string;
	hash: string;
	ip: string;
	isS3: boolean;
	isWatched: boolean;
	name: string;
	original: string;
	path: string;
	size: string;
	sourceUrl?: string | undefined;
	sourceCreator?: string | undefined;
	sourceCreatorUrl?: string | undefined;
	sourceTitle?: string | undefined;
	sourceNotes?: string | undefined;
	sourcePublishedDate?: string | undefined;
	type: string;
}

export interface File {
	createdAt: Date;
	editedAt: Date | null;
	hash: string;
	ip: string;
	isS3: boolean;
	isWatched: boolean;
	name: string;
	original: string;
	quarantine: boolean;
	quarantineFile: {
		name: string;
	};
	size: number;
	sourceUrl?: string | null;
	sourceCreator?: string | null;
	sourceCreatorUrl?: string | null;
	sourceTitle?: string | null;
	sourceNotes?: string | null;
	sourcePublishedDate?: Date | string | null;
	width?: number | null;
	height?: number | null;
	processingStatus?: string;
	type: string;
	userId?: number | null;
	// id: number;
	uuid: string;
}

export interface FileWithId extends File {
	id: number;
}

export interface ExtendedFile extends File {
	preview?: string;
	thumb?: string;
	url?: string;
}

export interface FileWithAlbums extends ExtendedFile {
	albums: {
		name: string;
		userId: number;
		uuid: string;
	}[];
}

export interface ExtendedFileWithData extends ExtendedFile {
	data: {
		filename: string;
		hash: string;
		mimeType: string;
		originalName: string;
		size: number;
	};
}

export interface Album {
	_count?: any;
	cover?: string;
	createdAt: Date;
	editedAt: Date | null;
	files?: File[];
	id: number;
	name: string;
	nsfw: boolean;
	sortOrder?: string | null;
	viewMode?: string;
	userId: number;
	uuid: string;
	zippedAt: Date | null;
}

export interface Settings {
	// savedStatistics: string[];
	[key: string]: string[] | boolean | number | string;
	S3AccessKey: string;
	S3Bucket: string;
	S3Endpoint: string;
	S3PathStyle: boolean;
	S3Private: boolean;
	S3PublicUrl: string;
	S3StoreThumbnails: boolean;
	S3Region: string;
	S3SecretKey: string;
	anonymousUploadsEnabled: boolean;
	anonymousUploadsMaxSize: number;
	anonymousUploadNotificationsEnabled: boolean;
	anonymousUploadsPerIpLimit: number;
	anonymousUploadsWindowMinutes: number;
	backgroundImageURL: string;
	blockNoExtension: boolean;
	blockedExtensions: string[];
	altchaEnabled: boolean;
	chunkSize: number;
	chunkedUploadsTimeout: number;
	defaultSortOrder: string;
	disableStatisticsCron: boolean;
	disableUpdateCheck: boolean;
	enableMixedCaseFilenames: boolean;
	enabledStatistics: string[];
	generateOriginalFileNameWithIdentifier: boolean;
	generateThumbnails: boolean;
	generateZips: boolean;
	generatedAlbumLength: number;
	generatedFilenameLength: number;
	instanceUrl: string;
	logoURL: string;
	maxSize: number;
	metaDescription: string;
	metaDomain: string;
	metaKeywords: string;
	metaTwitterHandle: string;
	port: number;
	privacyPolicyPageContent: string;
	publicMode: boolean;
	rateLimitMax: number;
	rateLimitWindow: number;
	rulesPageContent: string;
	saveDuplicatesToAlbum: boolean;
	secret: string;
	serveUploadsFrom: string;
	serviceName: string;
	showDocsMenu: boolean;
	showFaqMenu: boolean;
	showFooter: boolean;
	showGithubIcon: boolean;
	showGuidesMenu: boolean;
	smtpEnabled: boolean;
	smtpFrom: string;
	smtpHost: string;
	smtpPassword: string;
	smtpPort: number;
	smtpSecure: boolean;
	smtpUser: string;
	statisticsCron: string;
	termsOfServicePageContent: string;
	timezone: string;
	updateCheckCron: string;
	useNetworkStorage: boolean;
	useUrlShortener: boolean;
	userAccounts: boolean;
	usersStorageQuota: number;
	yourlsApiUrl: string;
	yourlsSignature: string;
}

export interface RouteOptions {
	debug?: boolean;
	method: string;
	middlewares?: (string | { [index: number | string]: any })[];
	// options?: { [index: number | string]: any };
	options?: {
		[index: number | string]: any;
		rateLimit?: {
			max: number;
			timeWindow: number;
		};
	};
	schema?: any;
	url: string;
}

export interface UploadResult {
	deleteUrl?: string;
	hash?: string;
	name?: string;
	repeated?: boolean;
	size?: number;
	thumb?: string;
	url?: string;
	uuid: string;
}
