#!/usr/bin/env bash

# Exit immediately if a command exits with a non-zero status.
# This ensures that the setup process stops at the first sign of failure, preventing inconsistent states.
set -e

echo "Setting up environment..."

#
# Environment Variable Setup
# Ensure local, staging and production environment files exist by copying sample defaults.
# This prevents crashes due to missing configuration files in non-dev environments.
#
if ! test -f .env.local; then
  echo "Creating .env.local from .env.sample..."
  cp .env.sample .env.local
fi

if ! test -f .env.development; then
  echo "Creating .env.development from .env.sample..."
  cp .env.sample .env.development
fi

#
# Code Generation
# We must aggregate locales and models BEFORE running database migrations.
# Prisma relies on the aggregated 'schema.prisma' file to know the database structure.
#

mkdir ./locales
touch ./prisma/schema.prisma

echo 'Aggregating locales and models...'
npm run aggregate:locales
npm run aggregate:models

#
# Database Setup
# Reset the database to apply the current schema from scratch.
# This ensures the local database is in sync with the codebase.
#
echo 'Setting up prisma database...'
# Fixed typo: Removed extra dash after .env.local
npx dotenv -e .env.local -- npx prisma migrate reset --force

echo "✅ Setup completed \o/"
