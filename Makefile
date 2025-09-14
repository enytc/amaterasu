.PHONY: help editor setup deps clean-deps build lint fmt count-lines env dev-emails export-emails aggregate-models prisma-generate prisma-migrate info

# Variables
APP_NAME := amaterasu
VERSION := $(shell git describe --tags --always --dirty)
BUILD_TIME := $(shell date -u '+%Y-%m-%d_%H:%M:%S')
BUN_VERSION := 1.2.20

# Default target
help: ## Show this help message
	@echo "Available commands:"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

# Development
editor: ## Open code editor
	@code amaterasu.code-workspace

setup: ## Setup development environment
	@./framework/scripts/setup.sh

deps: ## Download dependencies
	@echo "Downloading dependencies..."
	npm install

clean-deps: ## Clean dependencies
	@rm -rf node_modules && rm -rf package-lock.json

# Build and Run
build: ## Build the application
	@echo "Building $(APP_NAME)..."
	npm run build:emails && npm run build
	@echo "✅ Build complete: bin/$(APP_NAME)"

lint: ## Lint files
	@npm run lint

fmt: ## Format files
	@npm run format

count-lines: ## Count lines of code
	@cloc --exclude-dir=node_modules .

dev-emails: ## Start emails dev server
	@npm run dev:emails

expor-emails: ## Export emails
	@npm run export:emails

aggregate-locales: ## Aggregate locales
	@npm run aggregate:locales

aggregate-models: ## Aggregate models
	@npm run aggregate:models

prisma-generate: ## Generate prisma client
	@npm run prisma:generate

prisma-migrate: ## Generate migrations
	@npm run prisma:migrate

env: ## Run development environment
	@tilt up

# Environment info
info: ## Show environment information
	@echo "=== Environment Information ==="
	@echo "App Name: $(APP_NAME)"
	@echo "Version: $(VERSION)"
	@echo "Build Time: $(BUILD_TIME)"
	@echo "Bun Version: $(BUN_VERSION)"
	@echo "=============================="
