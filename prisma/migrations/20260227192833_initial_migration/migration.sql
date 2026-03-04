-- CreateEnum
CREATE TYPE "WalletType" AS ENUM ('ACCOUNT', 'VAULT');

-- CreateEnum
CREATE TYPE "WalletStatus" AS ENUM ('PROCESSING', 'ACTIVE');

-- CreateEnum
CREATE TYPE "VaultStrategyType" AS ENUM ('STABILITY', 'WEALTH');

-- CreateEnum
CREATE TYPE "StrategyType" AS ENUM ('STABILITY', 'WEALTH');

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
    "id" STRING NOT NULL,
    "topic" STRING NOT NULL,
    "schemaName" STRING NOT NULL,
    "partition" STRING NOT NULL,
    "offset" STRING NOT NULL,
    "payload" JSONB NOT NULL,
    "metadata" JSONB NOT NULL,
    "error" STRING NOT NULL,
    "errorStack" STRING NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeadLetters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditTrails" (
    "id" STRING NOT NULL,
    "topic" STRING NOT NULL,
    "previousTopic" STRING,
    "previousSchemaName" STRING,
    "nextTopic" STRING,
    "nextSchemaName" STRING,
    "input" JSONB NOT NULL,
    "output" JSONB,
    "metadata" JSONB NOT NULL,
    "status" STRING,
    "error" STRING,
    "archived" STRING,
    "processedAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuditTrails_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Wallets" (
    "id" STRING NOT NULL,
    "userId" STRING NOT NULL,
    "externalId" STRING,
    "address" STRING,
    "network" STRING,
    "name" STRING NOT NULL,
    "type" "WalletType" NOT NULL,
    "status" "WalletStatus" NOT NULL DEFAULT 'PROCESSING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vaults" (
    "id" STRING NOT NULL,
    "userId" STRING NOT NULL,
    "walletId" STRING NOT NULL,
    "strategyId" STRING NOT NULL,
    "period" INT4 NOT NULL,
    "strategy" "VaultStrategyType" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "unlockAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Vaults_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Strategies" (
    "id" STRING NOT NULL,
    "name" STRING NOT NULL,
    "type" "StrategyType" NOT NULL,
    "allocation" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Strategies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transactions" (
    "id" STRING NOT NULL,
    "userId" STRING NOT NULL,
    "originatorId" STRING NOT NULL,
    "amount" STRING NOT NULL,
    "netAmount" STRING NOT NULL,
    "exchangeRateQuote" STRING NOT NULL,
    "exchangeRateQuoteCurrency" "TransactionCurrency" NOT NULL,
    "exchangeRateAmount" STRING NOT NULL,
    "exchangeRateAmountCurrency" "TransactionCurrency" NOT NULL,
    "fees" STRING NOT NULL,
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
    "id" STRING NOT NULL,
    "userId" STRING NOT NULL,
    "sessionId" STRING,
    "paymentProviderCustomerId" STRING,
    "kycStatus" "KYCStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "tosLink" STRING,
    "signedAgreementId" STRING,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KYCs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Users" (
    "id" STRING NOT NULL,
    "providerUserId" STRING NOT NULL,
    "email" STRING NOT NULL,
    "fullName" STRING NOT NULL,
    "displayName" STRING,
    "avatarUrl" STRING,
    "documentNumber" STRING,
    "documentType" "DocumentType" NOT NULL DEFAULT 'CPF',
    "country" "Country" NOT NULL DEFAULT 'BR',
    "currency" "Currency" NOT NULL DEFAULT 'BRL',
    "locale" "Locale" NOT NULL DEFAULT 'PT',
    "role" "Role" NOT NULL DEFAULT 'USER',
    "isOnboarded" BOOL NOT NULL DEFAULT false,
    "isApproved" BOOL NOT NULL DEFAULT false,
    "isBanned" BOOL NOT NULL DEFAULT false,
    "dateOfBirth" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Devices" (
    "id" STRING NOT NULL,
    "userId" STRING NOT NULL,
    "deviceId" STRING NOT NULL,
    "deviceModel" STRING NOT NULL,
    "deviceOSVersion" STRING NOT NULL,
    "platform" "Platform" NOT NULL,
    "pushToken" STRING NOT NULL,
    "location" STRING NOT NULL,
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
