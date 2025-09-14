#!/usr/bin/env bash

set -e

echo "Setting up environment..."

if ! test -f .env.staging; then
  cp .env.development .env.staging
fi

if ! test -f .env.production; then
  cp .env.development .env.production
fi

if ! test -f auth_key_development.p8; then
  touch auth_key_development.p8
fi

if ! test -f private_key_development.pem; then
  openssl ecparam -name secp256k1 -genkey -out private_key_development.pem
fi

if ! test -f public_key_development.pem; then
  openssl ec -in private_key_development.pem -pubout -out public_key_development.pem
fi

echo 'Setting up prisma database...'

npx dotenv -e .env.local -- npx prisma migrate reset

echo 'Prisma setup completed'

touch ./prisma/schema.prisma

npm run aggregate:locales

npm run aggregate:models

echo "Creating namespace..."

kubectl create namespace amaterasu

echo "✅ Setup completed \o/"
