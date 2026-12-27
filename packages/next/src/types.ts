import type * as React from 'react';

export interface NavItem {
	disabled?: boolean;
	external?: boolean;
	href: string;
	icon?: string;
	title: string;
}

export interface NavigationProps {
	children?: React.ReactNode;
	items?: NavItem[];
}

export interface User {
	admin?: boolean;
	name: string;
}

export interface Role {
	name: string;
}

export interface LocalStorageUser {
	apiKey?: string | null;
	roles: Role[];
	token: string;
	username: string;
	uuid: string;
}

export type FilePropsType = 'admin' | 'album' | 'publicAlbum' | 'quarantine' | 'tag' | 'uploads';
export type FileProps = {
	albumUuid?: string;
	identifier?: string;
	ip?: string;
	query?: PageQuery;
	tagUuid?: string;
	type: FilePropsType;
	userUuid?: string;
};

export type File = {
	createdAt: string;
	hash: string;
	ip: string;
	name: string;
	original: string;
	preview?: string;
	quarantine: boolean;
	size: number;
	sourceUrl?: string | null;
	sourceCreator?: string | null;
	sourceCreatorUrl?: string | null;
	sourceTitle?: string | null;
	sourceNotes?: string | null;
	sourcePublishedDate?: string | null;
	width?: number | null;
	height?: number | null;
	processingStatus?: string;
	thumb: string;
	type: string;
	url: string;
	uuid: string;
};

export interface UploadFile {
	albumUuid: string | null;
	bytesSent: number;
	bytesTotal: number;
	error?: string;
	name: string;
	processing: boolean;
	progress: number;
	status: string;
	type: string;
	url: string | undefined;
	uuid: string;
}

export type PageQuery = {
	limit?: number;
	page?: number;
	publicOnly?: boolean;
	search?: string;
	withoutAlbums?: string;
};

export interface FileWithAdditionalData extends File {
	createdAt: string;
	hash: string;
	ip: string;
	original: string;
	preview?: string;
	quarantine: boolean;
	size: number;
	thumb: string;
	albums?: {
		name: string;
		uuid: string;
		user?: {
			username: string;
			uuid: string;
		} | null;
	}[];
	user?: {
		createdAt: number;
		enabled: boolean;
		roles: {
			name: string;
		}[];
		username: string;
		uuid: string;
	};
}

export interface FileWithIndex extends FileWithAdditionalData {
	index: number;
}

export interface Settings {
	authMethod: 'account' | 'keycloak';
	anonymousUploadsEnabled: boolean;
	anonymousUploadsMaxSize: number;
	backgroundImageURL: string;
	blockedExtensions: string[];
	chunkSize: number;
	logoURL: string;
	maxSize: number;
	metaDescription: string;
	metaDomain: string;
	metaKeywords: string;
	metaTwitterHandle: string;
	privacyPolicyPageContent: boolean;
	publicMode: boolean;
	altchaEnabled: boolean;
	rulesPageContent: boolean;
	serveUploadsFrom: string;
	serviceName: string;
	showDocsMenu: boolean;
	showFaqMenu: boolean;
	showFooter: boolean;
	showGithubIcon: boolean;
	showGuidesMenu: boolean;
	termsOfServicePageContent: boolean;
	useNetworkStorage: boolean;
	useUrlShortener: boolean;
	userAccounts: boolean;
}

export interface Album {
	count?: number;
	cover?: string;
	createdAt: string;
	description: string;
	editedAt: string;
	files?: FileWithAdditionalData[];
	isOwner?: boolean;
	name: string;
	nsfw: boolean;
	// Email the album owner and members when someone uploads through a public link
	notifyOnPublicUpload?: boolean;
	// The email of the album owner, only different from the current user on shared albums
	owner?: string;
	sortOrder?: string | null;
	viewMode?: ViewMode;
	uuid: string;
	zippedAt: string;
}

export interface AlbumMember {
	createdAt: string;
	isOwner: boolean;
	username: string;
	uuid: string;
}

export interface AlbumInvite {
	code: string;
	createdAt: string;
	email: string | null;
}

export interface AlbumShareResponse {
	code?: string;
	emailSent: boolean;
	inviteUrl?: string;
	message: string;
	type: 'invite' | 'member';
}

export type ViewMode = 'list' | 'thumbs';

export interface ApiKey {
	uuid: string;
	name: string;
	prefix: string;
	start: string;
	enabled: boolean;
	expiresAt: string | null;
	permissions: string[];
	lastUsedAt: string | null;
	createdAt: string;
	editedAt: string | null;
}

export interface UserSession {
	id: number;
	ip: string | null;
	userAgent: string | null;
	current: boolean;
	expiresAt: string;
	lastRotatedAt: string | null;
	createdAt: string;
}

export interface AuditLog {
	id: number;
	uuid: string;
	action: string;
	actorAuthMethod: string;
	actorUserId: number | null;
	actorApiKeyId: number | null;
	targetType: string | null;
	targetUuid: string | null;
	metadata: unknown;
	requestIp: string | null;
	userAgent: string | null;
	createdAt: string;
	actor?: { uuid: string; username: string } | null;
	apiKey?: { uuid: string; name: string; start: string } | null;
}

export const enum MessageType {
	Uninitialized = -1,
	Success,
	Error
}

export interface Tag {
	name: string;
	uuid: string;
}

export interface ApiUser {
	apiKey?: string;
	createdAt: string;
	enabled?: string;
	id: number;
	passwordEditedAt?: Date;
	roles: {
		name: string;
	}[];
	storageQuota: {
		overQuota: boolean;
		quota: number;
		used: number;
	};
	username: string;
	uuid: string;
}

export interface UserWithCount extends ApiUser {
	_count: {
		files: number;
	};
	size: Number;
}

export interface Invite {
	// Set on invites created by the album sharing dialog
	album?: {
		name: string;
		uuid: string;
	} | null;
	code: string;
	createdAt: string;
	createdBy: {
		username: string;
		uuid: string;
	};
	editedAt: string;
	email?: string | null;
	used: boolean;
	usedBy: {
		username: string;
		uuid: string;
	};
}

export interface BreadcrumbPage {
	name: string;
	url: string;
}

export interface TagWithCount extends Tag {
	_count: {
		files: number;
	};
	parents?: Tag[];
	children?: Tag[];
}

export interface StorageQuota {
	overQuota: boolean;
	quota: number;
	used: number;
}

export interface UserWithCountAndQuota extends UserWithCount {
	storageQuota: StorageQuota;
}

export interface AlbumLink {
	albumUuid: string;
	allowUploads: boolean;
	createdAt: string;
	editedAt: string | null;
	enableDownload: boolean;
	enabled: boolean;
	expiresAt: string | null;
	hideFiles: boolean;
	identifier: string;
	uuid: string;
	viewMode: ViewMode | null;
	views: number;
}

export interface Setting {
	category: string;
	description: string;
	example?: string;
	key: string;
	name: string;
	notice?: string;
	options?: { label: string; value: string }[];
	type: string;
	value: any;
}

export interface ReleaseNotes {
	body: string;
	name: string;
	url: string;
	version: string;
}

export interface UpdateCheck {
	latestVersion: string;
	latestVersionUrl: string;
	releaseNotes: ReleaseNotes[];
	updateAvailable: boolean;
}

export interface MetadataBuilder {
	description?: string;
	openGraph: {
		description?: string;
		images?: string[];
		title?: string;
	};
	title: string;
	twitter: {
		description?: string;
		images?: string[];
		title?: string;
	};
}
