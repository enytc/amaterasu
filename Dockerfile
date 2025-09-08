# Use the official Bun image
# See all versions at https://hub.docker.com/r/oven/bun/tags
FROM oven/bun:1.2.20-debian AS base

ENV NODE_ENV=production

WORKDIR /usr/src/app

RUN apt-get update && apt-get upgrade -y

RUN apt-get install -y --no-install-recommends tzdata tini

# Install dependencies into temp directory
# This will cache them and speed up future builds
FROM base AS install

RUN mkdir -p /temp/dev

COPY package.json bun.lock /temp/dev/

RUN cd /temp/dev && bun install --frozen-lockfile

# Install with --production (exclude devDependencies)
RUN mkdir -p /temp/prod

COPY package.json bun.lock /temp/prod/

RUN cd /temp/prod && bun install --frozen-lockfile --production

# Copy node_modules from temp directory
# Then copy all (non-ignored) project files into the image
FROM base AS prerelease

COPY --from=install /temp/dev/node_modules node_modules

COPY . .

# Build
ENV NODE_ENV=production

# Copy production dependencies and source code into final image
FROM base AS release

# Install system dependencies
RUN apk --no-cache add ca-certificates tzdata tini coreutils

COPY --from=install /temp/prod/node_modules node_modules

COPY --from=prerelease /usr/src/app/index.ts .

COPY --from=prerelease /usr/src/app/package.json .

# Run the app

USER bun

# Entrypoint definition
ENTRYPOINT ["/sbin/tini", "--"]

# Command to run the executable
CMD ["bun", "run", "index.ts"]
