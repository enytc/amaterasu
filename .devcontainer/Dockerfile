# syntax=docker/dockerfile:1

ARG NODE_ENV=development

# Development image
FROM node:22.19.0-bookworm-slim

ENV NODE_ENV=$NODE_ENV

WORKDIR /usr/src/app

# Use cache mounts for apt to speed up re-builds
RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked \
    apt-get update && apt-get upgrade -y && \
    apt-get install -y --no-install-recommends tzdata tini coreutils openssl

# Install npm latest once and keep it cached
RUN --mount=type=cache,target=/root/.npm \
    npm install -g npm@latest

# Copy package files first to leverage Docker cache for npm install
COPY package*.json ./
COPY base.prisma ./

# Use cache mount for npm and npx to speed up installs and generation
RUN --mount=type=cache,target=/root/.npm \
    mkdir -p ./prisma && touch ./prisma/schema.prisma && \
    npm install

# Copy source needed for aggregation and generation
COPY framework/ ./framework/
COPY domains/ ./domains/

# Run aggregation and generation
RUN --mount=type=cache,target=/root/.npm \
    mkdir -p locales && \
    npm run aggregate:locales && \
    npm run aggregate:models && \
    npx prisma generate

# Copy the rest of the application
COPY . .

ENTRYPOINT ["/usr/bin/tini", "--"]

CMD ["/bin/sh", "-c", "npx tsx index.ts | npx pino-pretty"]
