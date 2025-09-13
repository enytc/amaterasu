#### Build image ####

ARG NODE_ENV=production

FROM node:22.19.0-bookworm-slim AS build

WORKDIR /usr/src/app

COPY package*.json /usr/src/app/

ENV NODE_ENV $NODE_ENV

RUN npm ci

COPY . .

RUN npm run build

RUN mkdir locales

RUN node ./dist/framework/helpers/aggregate-locales.js

#### Production image ####

# Production base image
FROM node:22.19.0-bookworm-slim

# Home dir
WORKDIR /usr/src/app

# Update system
RUN apt-get update && apt-get upgrade -y

# Install system dependencies
RUN apt-get install -y --no-install-recommends tzdata tini coreutils

# Run as node user
USER node

# Node environment
ENV NODE_ENV $NODE_ENV

# Copy dependencies
COPY --chown=node:node --from=build /usr/src/app/node_modules /usr/src/app/node_modules

# Copy codebase
COPY --chown=node:node --from=build /usr/src/app/dist /usr/src/app/dist

# Copy locales
COPY --chown=node:node --from=build /usr/src/app/locales /usr/src/app/locales

ENTRYPOINT ["/usr/bin/tini", "--"]

CMD ["node", "dist/index.js"]
