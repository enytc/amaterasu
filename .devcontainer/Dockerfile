ARG NODE_ENV=development

# Development image
FROM node:22.19.0-bookworm-slim

WORKDIR /usr/src/app

RUN apt-get update && apt-get upgrade -y

RUN apt-get install -y --no-install-recommends tzdata tini coreutils

COPY package*.json /usr/src/app/

ENV NODE_ENV $NODE_ENV

RUN npm install -g npm@latest

RUN npm install

COPY . .

RUN mkdir locales

RUN npx tsx ./framework/helpers/aggregate-locales.ts | npx pino-pretty

ENTRYPOINT ["/usr/bin/tini", "--"]

CMD ["npx", "tsx", "watch", "index.ts", "|", "npx", "pino-pretty"]
