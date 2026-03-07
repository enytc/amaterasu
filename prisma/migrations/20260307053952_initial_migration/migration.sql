-- CreateEnum
CREATE TYPE "WalletType" AS ENUM ('ACCOUNT', 'VAULT');

-- CreateEnum
CREATE TYPE "WalletStatus" AS ENUM ('PROCESSING', 'ACTIVE');

-- CreateEnum
CREATE TYPE "WalletGroupType" AS ENUM ('ACCOUNT', 'VAULT');

-- CreateEnum
CREATE TYPE "StrategyType" AS ENUM ('STABILITY', 'WEALTH');

-- CreateEnum
CREATE TYPE "VaultStrategyType" AS ENUM ('STABILITY', 'WEALTH');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('DEPOSIT', 'WITHDRAW', 'ALLOCATION');

-- CreateEnum
CREATE TYPE "TransactionStatus" AS ENUM ('SUCCESS', 'PROCESSING', 'FAILED');

-- CreateEnum
CREATE TYPE "TransactionCurrency" AS ENUM ('USD', 'BRL', 'BTC', 'ETH', 'USDC');

-- CreateEnum
CREATE TYPE "TransactionPaymentMethod" AS ENUM ('PIX', 'NONE');

-- CreateEnum
CREATE TYPE "KYCStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'APPROVED', 'DECLINED', 'IN_REVIEW', 'RESUBMITTED', 'EXPIRED', 'ABANDONED', 'KYC_EXPIRED');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('SSN', 'CPF');

-- CreateEnum
CREATE TYPE "Country" AS ENUM ('US', 'BR');

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('USD', 'BRL');

-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('EN', 'PT');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "Platform" AS ENUM ('IOS', 'ANDROID');

-- CreateTable
CREATE TABLE "DeadLetters" (
    "id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "schemaName" TEXT NOT NULL,
    "partition" TEXT NOT NULL,
    "offset" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "metadata" JSONB NOT NULL,
    "error" TEXT NOT NULL,
    "errorStack" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeadLetters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditTrails" (
    "id" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "previousTopic" TEXT,
    "previousSchemaName" TEXT,
    "nextTopic" TEXT,
    "nextSchemaName" TEXT,
    "input" JSONB NOT NULL,
    "output" JSONB,
    "metadata" JSONB NOT NULL,
    "status" TEXT,
    "error" TEXT,
    "archived" TEXT,
    "processedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditTrails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Wallets" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "externalId" TEXT,
    "address" TEXT,
    "network" TEXT,
    "type" "WalletType" NOT NULL,
    "status" "WalletStatus" NOT NULL DEFAULT 'PROCESSING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletGroups" (
    "id" TEXT NOT NULL,
    "walletGroupId" TEXT NOT NULL,
    "type" "WalletGroupType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletGroups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Strategies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "StrategyType" NOT NULL,
    "allocation" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Strategies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vaults" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "strategyId" TEXT NOT NULL,
    "period" INTEGER NOT NULL,
    "strategy" "VaultStrategyType" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "unlockAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vaults_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transactions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "originatorId" TEXT NOT NULL,
    "amount" TEXT NOT NULL,
    "netAmount" TEXT NOT NULL,
    "exchangeRateQuote" TEXT NOT NULL,
    "exchangeRateQuoteCurrency" "TransactionCurrency" NOT NULL,
    "exchangeRateAmount" TEXT NOT NULL,
    "exchangeRateAmountCurrency" "TransactionCurrency" NOT NULL,
    "fees" TEXT NOT NULL,
    "paymentMethod" "TransactionPaymentMethod" NOT NULL DEFAULT 'NONE',
    "type" "TransactionType" NOT NULL,
    "status" "TransactionStatus" NOT NULL,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KYCs" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "paymentProviderCustomerId" TEXT,
    "kycStatus" "KYCStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "tosLink" TEXT,
    "signedAgreementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KYCs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Users" (
    "id" TEXT NOT NULL,
    "providerUserId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "displayName" TEXT,
    "avatarUrl" TEXT,
    "documentNumber" TEXT,
    "documentType" "DocumentType" NOT NULL DEFAULT 'CPF',
    "country" "Country" NOT NULL DEFAULT 'BR',
    "currency" "Currency" NOT NULL DEFAULT 'BRL',
    "locale" "Locale" NOT NULL DEFAULT 'PT',
    "role" "Role" NOT NULL DEFAULT 'USER',
    "isOnboarded" BOOLEAN NOT NULL DEFAULT false,
    "isApproved" BOOLEAN NOT NULL DEFAULT false,
    "isBanned" BOOLEAN NOT NULL DEFAULT false,
    "dateOfBirth" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Devices" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "deviceModel" TEXT NOT NULL,
    "deviceOSVersion" TEXT NOT NULL,
    "platform" "Platform" NOT NULL,
    "pushToken" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeadLetters_topic_idx" ON "DeadLetters"("topic");

-- CreateIndex
CREATE INDEX "AuditTrails_topic_idx" ON "AuditTrails"("topic");

-- CreateIndex
CREATE INDEX "AuditTrails_status_idx" ON "AuditTrails"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Wallets_externalId_key" ON "Wallets"("externalId");

-- CreateIndex
CREATE INDEX "Wallets_userId_idx" ON "Wallets"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "WalletGroups_walletGroupId_key" ON "WalletGroups"("walletGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "Vaults_walletId_key" ON "Vaults"("walletId");

-- CreateIndex
CREATE INDEX "Vaults_userId_idx" ON "Vaults"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "KYCs_userId_key" ON "KYCs"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "KYCs_sessionId_key" ON "KYCs"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "KYCs_paymentProviderCustomerId_key" ON "KYCs"("paymentProviderCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "Users_providerUserId_key" ON "Users"("providerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Users_email_key" ON "Users"("email");

-- CreateIndex
CREATE INDEX "Devices_userId_idx" ON "Devices"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Devices_deviceId_userId_key" ON "Devices"("deviceId", "userId");
