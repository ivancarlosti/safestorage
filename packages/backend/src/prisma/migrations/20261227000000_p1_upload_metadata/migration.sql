-- P1: upload sessions, metadata, tag hierarchy, S3 options
ALTER TABLE `files`
    ADD COLUMN `sourceCreator` VARCHAR(255) NULL,
    ADD COLUMN `sourceCreatorUrl` VARCHAR(1024) NULL,
    ADD COLUMN `sourceTitle` VARCHAR(512) NULL,
    ADD COLUMN `sourceNotes` TEXT NULL,
    ADD COLUMN `sourcePublishedDate` DATETIME(3) NULL,
    ADD COLUMN `width` INTEGER NULL,
    ADD COLUMN `height` INTEGER NULL,
    ADD COLUMN `processingStatus` VARCHAR(32) NOT NULL DEFAULT 'pending';

CREATE INDEX `files_hash_size_idx` ON `files`(`hash`, `size`);

CREATE TABLE `tagRelations` (
    `parentId` INTEGER NOT NULL,
    `childId` INTEGER NOT NULL,

    INDEX `tagRelations_childId_idx`(`childId`),
    PRIMARY KEY (`parentId`, `childId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tagRelations` ADD CONSTRAINT `tagRelations_parentId_fkey` FOREIGN KEY (`parentId`) REFERENCES `tags`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `tagRelations` ADD CONSTRAINT `tagRelations_childId_fkey` FOREIGN KEY (`childId`) REFERENCES `tags`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE `uploadSessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uuid` VARCHAR(191) NOT NULL,
    `userId` INTEGER NULL,
    `anonymousTokenHash` VARCHAR(191) NULL,
    `name` VARCHAR(1024) NOT NULL,
    `size` VARCHAR(191) NOT NULL,
    `type` VARCHAR(255) NOT NULL,
    `chunkSize` INTEGER NOT NULL,
    `totalChunks` INTEGER NOT NULL,
    `status` VARCHAR(32) NOT NULL DEFAULT 'uploading',
    `storage` VARCHAR(16) NOT NULL DEFAULT 'local',
    `albumId` INTEGER NULL,
    `albumUuid` VARCHAR(191) NULL,
    `linkIdentifier` VARCHAR(191) NULL,
    `s3Path` VARCHAR(1024) NULL,
    `s3UploadId` VARCHAR(1024) NULL,
    `partSize` INTEGER NULL,
    `metadata` TEXT NULL,
    `result` LONGTEXT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `uploadSessions_uuid_key`(`uuid`),
    INDEX `uploadSessions_userId_idx`(`userId`),
    INDEX `uploadSessions_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `uploadChunks` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `sessionId` INTEGER NOT NULL,
    `index` INTEGER NOT NULL,
    `size` INTEGER NOT NULL,
    `hash` VARCHAR(128) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `uploadChunks_sessionId_index_key`(`sessionId`, `index`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `uploadSessions` ADD CONSTRAINT `uploadSessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `uploadChunks` ADD CONSTRAINT `uploadChunks_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `uploadSessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `settings`
    ADD COLUMN `S3StoreThumbnails` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `S3Private` BOOLEAN NOT NULL DEFAULT false;
