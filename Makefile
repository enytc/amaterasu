.PHONY: help code setup deps clean-deps build lint fmt env export info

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
code: ## Open code editor
	@code amaterasu.code-workspace

setup: ## Setup development environment
	@./framework/scripts/setup.sh

deps: ## Download dependencies
	@echo "Downloading dependencies..."
	bun install

clean-deps: ## Clean dependencies
	@rm -rf node_modules && rm -rf bun.lock

# Build and Run
build: ## Build the application
	@echo "Building $(APP_NAME)..."
	bun build
	@echo "✅ Build complete: bin/$(APP_NAME)"

lint: ## Lint files
	@bun lint

fmt: ## Format files
	@bun format

export: ## Export emails
	@bun export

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
