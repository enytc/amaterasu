# ==============================================================================
# Amaterasu Project Management
# ==============================================================================
# This Makefile acts as the central control plane for the Amaterasu ecosystem.
# It abstracts complex shell commands, ensuring consistency across development,
# CI/CD, and production deployment workflows.
#
# Primary Goals:
# 1. Standardization: Every developer runs the same commands.
# 2. Simplicity: Hides the complexity of Docker, K8s, and build flags.
# 3. Speed: optimized targets for rapid iteration (e.g., build-load).
#
# Usage:
#   make [target] [variable=value]
#   Example: make deploy-single file=gateways/graphql-gw.yml
# ==============================================================================

# --- Configuration & Variables ---

# Project Identity
APP_NAME := amaterasu

# Versioning: Tries to get a Git tag, otherwise falls back to the commit hash.
# "dirty" indicates uncommitted changes.
VERSION := $(shell git describe --tags --always --dirty 2>/dev/null || echo "unknown")

# Build Metadata: Used for embedding build time into artifacts.
BUILD_TIME := $(shell date -u '+%Y-%m-%d_%H:%M:%S')

# Environment: Detects the runtime Node.js version for debugging.
NODE_VERSION := $(shell node -v)

# Deployment Context: Default namespace for Kubernetes operations.
# Can be overridden via environment variable: `make deploy NAMESPACE=staging`
NAMESPACE ?= amaterasu

# --- Phony Targets Definition ---
# Declares targets that are abstract actions, not physical files.
.PHONY: help editor setup start expose export-envs status open-ui clean deps clean-deps \
        test build build-image lint fmt type-check count-lines \
        aggregate-locales aggregate-models prisma-generate prisma-migrate \
        tunnel info

# --- Help System ---

# The default target. Parsing the Makefile to generate self-documentation.
help: ## Show this help message
	@echo "Amaterasu Management Console"
	@echo "============================"
	@echo "Usage: make [target] [variable=value]"
	@echo ""
	@echo "Targets:"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-25s\033[0m %s\n", $$1, $$2}'

# --- Development Workflow ---

editor: ## Open the project in VS Code with the correct workspace context
	@code amaterasu.code-workspace

setup: ## Initialize the environment: generate keys, configs, and DB schema
	@./framework/scripts/setup.sh

start: ## Start the Nomad agent in development mode
	@sudo nomad agent -dev \
	  -bind 0.0.0.0 \
	  -network-interface='{{ GetDefaultInterfaces | attr "name" }}'

expose: ## Expose the Nomad address environment variable (Note: Run via 'eval $(make expose)')
	@echo "export NOMAD_ADDR=http://localhost:4646"

export-envs: ## Export a .env file to JSON (e.g., make export-envs file=.env)
	@if [ -z "$(file)" ]; then echo "Error: Please provide a file parameter (e.g., make export-envs file=.env)"; exit 1; fi
	@node -e 'const fs=require("fs"); const util=require("util"); console.log(JSON.stringify(util.parseEnv(fs.readFileSync(process.argv[1], "utf8")), null, 2))' $(file)

status: ## Show nomad node status
	@nomad node status

open-ui: ## Open the Nomad UI in the default browser
	@python3 -m webbrowser "http://localhost:4646/ui" || xdg-open "http://localhost:4646/ui" || open "http://localhost:4646/ui"

deps: ## Install Node.js dependencies
	@echo "Installing dependencies..."
	npm install

clean: ## Remove build artifacts (dist/)
	@echo "Cleaning artifacts..."
	@rm -rf dist
	@echo "✅ Clean complete"

clean-deps: ## Nuke dependencies: removes node_modules and lockfiles
	@echo "Removing dependencies..."
	@rm -rf node_modules package-lock.json
	@echo "✅ Dependencies removed"

# --- Code Quality & Analysis ---

test: ## Run unit test suite (Jest)
	@npm run test:unit

lint: ## Run static code analysis (oxlint) to catch bugs early
	@npm run lint

fmt: ## Format all source code using Prettier
	@npm run format

type-check: ## Verify TypeScript type safety across the entire project
	@npx tsc --noEmit

count-lines: ## Analyze codebase size statistics (cloc)
	@cloc --exclude-dir=node_modules .

# --- Build & Artifacts ---

build: ## Compile and bundle the application for production (esbuild)
	@echo "Building $(APP_NAME)..."
	npm run build
	@echo "✅ Build complete"

build-image: ## Build the local Docker image for Nomad dev
	@echo "Building Docker image $(APP_NAME):dev..."
	docker build -t amaterasu:dev .
	@echo "✅ Image build complete"

# --- Data & Schema Management ---

aggregate-locales: ## Compile split locale files into single JSON bundles
	@npm run aggregate:locales

aggregate-models: ## Merge split Prisma models into a single schema.prisma
	@npm run aggregate:models

prisma-generate: ## Generate the Prisma Client library from the schema
	@npm run prisma:generate

prisma-migrate: ## Apply schema changes to the local development database
	@npm run prisma:migrate

tunnel: ## Expose the local ingress to the internet via ngrok
	@ngrok http 8080

# --- Diagnostics ---

info: ## Print environment and build context information
	@echo "=== Amaterasu Build Information ==="
	@echo "Application: $(APP_NAME)"
	@echo "Version:     $(VERSION)"
	@echo "Build Time:  $(BUILD_TIME)"
	@echo "Node.js:     $(NODE_VERSION)"
	@echo "Namespace:   $(NAMESPACE)"
	@echo "==================================="
