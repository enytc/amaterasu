ARG NODE_ENV=development

# Development image
FROM node:22.19.0-bookworm-slim

WORKDIR /usr/src/app

RUN apt-get update && apt-get upgrade -y

RUN apt-get install -y --no-install-recommends tzdata tini coreutils

COPY package*.json /usr/src/app/

RUN npm install

COPY . .

RUN mkdir locales

RUN ./framework/scripts/aggregate-locales.sh

USER root

ENV NODE_ENV $NODE_ENV

ENTRYPOINT ["/usr/bin/tini", "--"]

CMD ["npx", "nodemon", "--watch", "**/*.ts", "--exec", "ts-node", "-r", "tsconfig-paths/register", "index.ts", "|", "npx", "pino-pretty"]
