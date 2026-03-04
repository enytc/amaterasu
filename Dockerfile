# syntax=docker/dockerfile:1
# ==============================================================================
# AMATERASU PROJECT DOCKERFILE
# ==============================================================================
# This Dockerfile implements a production-grade, battle-tested, and fail-proof
# multi-stage build process for the Amaterasu Node.js microservices ecosystem.
# 
# ARCHITECTURAL DECISIONS & INDUSTRY STANDARDS:
# 1. Multi-Stage Builds: We strictly separate dependency resolution, building, 
#    and final runtime environments. This minimizes the final image size and 
#    reduces the attack surface by excluding build tools and devDependencies.
# 2. Deterministic Builds: We use 'npm ci' to ensure reproducible builds based 
#    strictly on the package-lock.json.
# 3. Layer Caching: We copy 'package.json' and 'package-lock.json' before the 
#    source code to leverage Docker's layer caching, significantly speeding up 
#    subsequent builds if dependencies haven't changed.
# 4. PID 1 Problem Mitigation: Node.js is not designed to run as PID 1. It does 
#    not handle zombie process reaping or signal forwarding (SIGTERM/SIGINT) well. 
#    We use 'tini' as our entrypoint to solve this, ensuring graceful shutdowns 
#    and preventing resource leaks in Kubernetes.
# 5. Principle of Least Privilege: The final runtime executes as the unprivileged 
#    'node' user. We enforce strict ownership of files copied into the image to 
#    prevent container-escape vulnerabilities from gaining root access.
# ==============================================================================

# ------------------------------------------------------------------------------
# Stage 1: Dependencies (deps)
# ------------------------------------------------------------------------------
# Purpose: Resolve and install all dependencies required for the build process.
# We include devDependencies here because tools like TypeScript and esbuild 
# are required to compile the application.
# ------------------------------------------------------------------------------
FROM node:22.19.0-bookworm-slim AS deps

# Set the working directory
WORKDIR /usr/src/app

# Install system dependencies required for native Node.js modules (e.g., Sentry)
# and for Prisma to properly download and generate its client binaries.
# We use --no-install-recommends to avoid bloat, and clean up apt cache after.
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Copy package manifests first to maximize Docker cache efficiency.
COPY package*.json ./

# Create a placeholder schema.prisma. 
# WHY: If a package's postinstall script triggers 'prisma generate', it requires 
# a schema file to exist. This placeholder prevents the install from failing.
RUN mkdir -p ./prisma && touch ./prisma/schema.prisma

# Install all dependencies exactly as specified in package-lock.json.
RUN npm ci

# ------------------------------------------------------------------------------
# Stage 2: Builder (builder)
# ------------------------------------------------------------------------------
# Purpose: Compile the TypeScript application into optimized JavaScript.
# This stage takes the dependencies from 'deps' and the source code to 
# produce the final executable artifacts.
# ------------------------------------------------------------------------------
FROM node:22.19.0-bookworm-slim AS builder

WORKDIR /usr/src/app

# Copy the node_modules from the 'deps' stage.
COPY --from=deps /usr/src/app/node_modules ./node_modules

# Copy the rest of the application source code.
COPY . .

# Build the application using our configured bundler (esbuild).
RUN npm run build

# Aggregate framework-specific assets (locales and models).
# These scripts merge modular files into central artifacts used at runtime.
RUN mkdir -p locales
RUN npm run aggregate:locales
RUN mkdir -p prisma && touch prisma/schema.prisma
RUN npm run aggregate:models

# Generate the actual Prisma Client using the aggregated models.
RUN npx prisma generate

# ------------------------------------------------------------------------------
# Stage 3: Production Dependencies (prod-deps)
# ------------------------------------------------------------------------------
# Purpose: Isolate a clean node_modules directory containing ONLY production 
# dependencies. This guarantees that dev tools (like TS, ESLint) do not bloat 
# or introduce vulnerabilities into the final runtime image.
# ------------------------------------------------------------------------------
FROM node:22.19.0-bookworm-slim AS prod-deps

WORKDIR /usr/src/app

# Install openssl for Prisma (required at runtime for DB connections).
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN mkdir -p ./prisma && touch ./prisma/schema.prisma

# Ensure NODE_ENV is production BEFORE running npm ci.
# WHY: This ensures npm doesn't install devDependencies and skips dev-specific 
# lifecycle scripts, creating a deterministic and clean production state.
ENV NODE_ENV=production

# Install only production dependencies.
# We use --ignore-scripts to prevent dev-only lifecycle hooks (like husky) from failing.
RUN npm ci --omit=dev --ignore-scripts

# ------------------------------------------------------------------------------
# Stage 4: Runner (Final Production Image)
# ------------------------------------------------------------------------------
# Purpose: Create the leanest, most secure runtime environment possible.
# We copy only the built artifacts and production dependencies.
# ------------------------------------------------------------------------------
FROM node:22.19.0-bookworm-slim AS runner

# Set production environment variables.
ENV NODE_ENV=production

# Install 'tini' for robust PID 1 process management.
# Also install 'openssl' and 'ca-certificates' required by Prisma and HTTPS requests.
RUN apt-get update && apt-get install -y --no-install-recommends \
    tini \
    openssl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

# Switch to the unprivileged 'node' user provided by the base image.
# WHY: Running as root inside a container is a severe security risk. If a 
# vulnerability allows container escape, the attacker has root on the host node.
# We must chown the files as we copy them to ensure the node user can read/execute them.

# Copy production dependencies (with proper ownership).
COPY --chown=node:node --from=prod-deps /usr/src/app/node_modules ./node_modules

# VERY IMPORTANT: Copy the generated Prisma client from the builder stage over the prod-deps.
# Because prod-deps ignores scripts, it does not generate the Prisma Client internally.
# We must inject the compiled binaries from the builder.
COPY --chown=node:node --from=builder /usr/src/app/node_modules/.prisma ./node_modules/.prisma
COPY --chown=node:node --from=builder /usr/src/app/node_modules/@prisma/client ./node_modules/@prisma/client

# Copy built application artifacts.
COPY --chown=node:node --from=builder /usr/src/app/dist ./dist

# Copy aggregated locales.
COPY --chown=node:node --from=builder /usr/src/app/locales ./locales

# Copy generated Prisma client and schema.
COPY --chown=node:node --from=builder /usr/src/app/prisma ./prisma

# Copy package.json
# WHY: APMs (like Sentry) and loggers often attempt to read package.json at runtime 
# to extract the application version and name for trace tagging.
COPY --chown=node:node package.json ./

# Switch execution to the 'node' user.
USER node

# Expose the standard ports (Documentation purposes).
# 8881: Webhooks Gateway | 8882: GraphQL Gateway | 50051: gRPC Services
EXPOSE 8881 8882 50051

# Define 'tini' as our init process.
# WHY: 'tini' spawns Node.js as a child process, forwards signals (SIGTERM/SIGINT)
# correctly for graceful shutdowns in Kubernetes, and reaps zombie processes.
ENTRYPOINT ["/usr/bin/tini", "--"]

# Start the application using Node.js.
# We use '--import' to load Sentry instrumentation before the main code executes.
CMD ["node", "--import", "./dist/instrument.js", "dist/index.js"]
