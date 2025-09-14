ARG NODE_ENV=development

# Development image
FROM node:22.19.0-bookworm-slim

ENV NODE_ENV $NODE_ENV

WORKDIR /usr/src/app

RUN apt-get update && apt-get upgrade -y

RUN apt-get install -y --no-install-recommends tzdata tini coreutils openssl

COPY package*.json /usr/src/app/

RUN mkdir ./prisma && touch ./prisma/schema.prisma

RUN npm install -g npm@latest

RUN npm install

COPY . .

RUN mkdir locales

RUN npm run aggregate:locales

RUN npm run aggregate:models

RUN npx prisma generate

ENTRYPOINT ["/usr/bin/tini", "--"]

CMD ["npx", "tsx", "watch", "index.ts", "|", "npx", "pino-pretty"]
