-- CreateTable sessions
CREATE TABLE `sessions` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uuid` VARCHAR(191) NOT NULL,
    `userId` INTEGER NOT NULL,
    `tokenHash` VARCHAR(191) NOT NULL,
    `ip` VARCHAR(255) NULL,
    `userAgent` TEXT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `lastRotatedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `sessions_uuid_key`(`uuid`),
    UNIQUE INDEX `sessions_tokenHash_key`(`tokenHash`),
    INDEX `sessions_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable apiKeys
CREATE TABLE `apiKeys` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uuid` VARCHAR(191) NOT NULL,
    `userId` INTEGER NOT NULL,
    `name` VARCHAR(255) NOT NULL DEFAULT '',
    `keyHash` VARCHAR(191) NOT NULL,
    `prefix` VARCHAR(32) NOT NULL DEFAULT '',
    `start` VARCHAR(64) NOT NULL DEFAULT '',
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `expiresAt` DATETIME(3) NULL,
    `permissions` TEXT NULL,
    `lastUsedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `editedAt` DATETIME(3) NULL,

    UNIQUE INDEX `apiKeys_uuid_key`(`uuid`),
    UNIQUE INDEX `apiKeys_keyHash_key`(`keyHash`),
    INDEX `apiKeys_userId_idx`(`userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable twoFactor
CREATE TABLE `twoFactor` (
    `userId` INTEGER NOT NULL,
    `encryptedSecret` TEXT NOT NULL,
    `recoveryHashes` TEXT NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `lastUsedStep` INTEGER NULL,
    `setupExpiresAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`userId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable auditLogs
CREATE TABLE `auditLogs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uuid` VARCHAR(191) NOT NULL,
    `action` VARCHAR(255) NOT NULL,
    `actorAuthMethod` VARCHAR(32) NOT NULL DEFAULT 'system',
    `actorUserId` INTEGER NULL,
    `actorApiKeyId` INTEGER NULL,
    `targetType` VARCHAR(64) NULL,
    `targetUuid` VARCHAR(191) NULL,
    `metadata` TEXT NULL,
    `requestIp` VARCHAR(255) NULL,
    `userAgent` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `auditLogs_uuid_key`(`uuid`),
    INDEX `auditLogs_action_idx`(`action`),
    INDEX `auditLogs_actorUserId_idx`(`actorUserId`),
    INDEX `auditLogs_actorApiKeyId_idx`(`actorApiKeyId`),
    INDEX `auditLogs_targetType_idx`(`targetType`),
    INDEX `auditLogs_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `apiKeys` ADD CONSTRAINT `apiKeys_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `twoFactor` ADD CONSTRAINT `twoFactor_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `auditLogs` ADD CONSTRAINT `auditLogs_actorUserId_fkey` FOREIGN KEY (`actorUserId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `auditLogs` ADD CONSTRAINT `auditLogs_actorApiKeyId_fkey` FOREIGN KEY (`actorApiKeyId`) REFERENCES `apiKeys`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Migrate existing plaintext API keys into hashed, scoped key records.
INSERT INTO `apiKeys` (`uuid`, `userId`, `name`, `keyHash`, `prefix`, `start`, `enabled`, `permissions`, `createdAt`, `editedAt`)
SELECT UUID(), `id`, 'Legacy key', SHA2(`apiKey`, 256), 'ss', LEFT(`apiKey`, 12), true, NULL, COALESCE(`apiKeyEditedAt`, `createdAt`), `apiKeyEditedAt`
FROM `users`
WHERE `apiKey` IS NOT NULL AND `apiKey` <> '';

-- Plaintext keys must not remain in the users table once their hashes are stored.
UPDATE `users` SET `apiKey` = NULL WHERE `apiKey` IS NOT NULL;
ALTER TABLE `users` DROP INDEX `users_apiKey_key`, DROP COLUMN `apiKey`, DROP COLUMN `apiKeyEditedAt`;

-- Replace reCAPTCHA with the self-hosted ALTCHA proof-of-work challenge.
ALTER TABLE `settings`
    ADD COLUMN `altchaEnabled` BOOLEAN NOT NULL DEFAULT true,
    DROP COLUMN `recaptchaSiteKey`,
    DROP COLUMN `recaptchaSecretKey`;
