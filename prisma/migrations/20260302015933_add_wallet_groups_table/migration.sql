-- CreateEnum
CREATE TYPE "WalletGroupType" AS ENUM ('ACCOUNT', 'VAULT');

-- CreateTable
CREATE TABLE "WalletGroups" (
    "id" STRING NOT NULL,
    "walletGroupId" STRING NOT NULL,
    "type" "WalletGroupType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletGroups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WalletGroups_walletGroupId_key" ON "WalletGroups"("walletGroupId");
