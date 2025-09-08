# Use the official Bun image
# See all versions at https://hub.docker.com/r/oven/bun/tags
FROM oven/bun:1.2.20-debian

ENV NODE_ENV=development

WORKDIR /usr/src/app

RUN apt-get update && apt-get upgrade -y

RUN apt-get install -y --no-install-recommends tzdata tini

COPY package.json .

COPY bun.lock .

RUN bun install

COPY . .

# Entrypoint definition
ENTRYPOINT ["/sbin/tini", "--"]

# Command to run the executable
CMD ["bun", "run", "--hot", "index.ts"]
