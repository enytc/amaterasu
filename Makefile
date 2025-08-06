.PHONY: help build run test clean docker-build docker-run docker-dev dev setup lint fmt vet security deps upgrade init-db migrate swagger docs

# Variables
APP_NAME := golang-project
VERSION := $(shell git describe --tags --always --dirty)
BUILD_TIME := $(shell date -u '+%Y-%m-%d_%H:%M:%S')
GO_VERSION := 1.24.0
DOCKER_IMAGE := $(APP_NAME):$(VERSION)
DOCKER_REGISTRY := localhost:5000

# Default target
help: ## Show this help message
	@echo "Available commands:"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

# Development
setup: ## Install development dependencies
	@echo "Setting up development environment..."
	go mod download
	go install github.com/golangci/golangci-lint/cmd/golangci-lint@latest
	go install github.com/cosmtrek/air@latest
	go install github.com/go-delve/delve/cmd/dlv@latest
	go install github.com/swaggo/swag/cmd/swag@latest
	@echo "✅ Development environment setup complete!"

deps: ## Download dependencies
	@echo "Downloading dependencies..."
	go mod download
	go mod verify

upgrade: ## Upgrade dependencies
	@echo "Upgrading dependencies..."
	go get -u ./...
	go mod tidy

# Build and Run
build: ## Build the application
	@echo "Building $(APP_NAME)..."
	CGO_ENABLED=0 GOOS=linux go build -a -installsuffix cgo \
		-ldflags "-X main.version=$(VERSION) -X main.buildTime=$(BUILD_TIME)" \
		-o bin/$(APP_NAME) .
	@echo "✅ Build complete: bin/$(APP_NAME)"

run: ## Run the application locally
	@echo "Running $(APP_NAME) locally..."
	go run main.go

dev: ## Run with hot reload using Air
	@echo "Starting development server with hot reload..."
	air -c .air.toml

debug: ## Run with debugger
	@echo "Starting application with debugger..."
	dlv debug --headless --listen=:2345 --api-version=2 --accept-multiclient

# Testing
test: ## Run tests
	@echo "Running tests..."
	go test -v -race -coverprofile=coverage.out ./...

test-coverage: test ## Run tests with coverage report
	@echo "Generating coverage report..."
	go tool cover -html=coverage.out -o coverage.html
	@echo "✅ Coverage report generated: coverage.html"

benchmark: ## Run benchmarks
	@echo "Running benchmarks..."
	go test -bench=. -benchmem ./...

# Code Quality
lint: ## Run linter
	@echo "Running linter..."
	golangci-lint run

fmt: ## Format code
	@echo "Formatting code..."
	go fmt ./...
	goimports -w .

vet: ## Run go vet
	@echo "Running go vet..."
	go vet ./...

security: ## Run security checks
	@echo "Running security checks..."
	@if command -v gosec >/dev/null 2>&1; then \
		gosec ./...; \
	else \
		echo "Installing gosec..."; \
		go install github.com/securecodewarrior/gosec/v2/cmd/gosec@latest; \
		gosec ./...; \
	fi

# Docker
docker-build: ## Build Docker image
	@echo "Building Docker image..."
	docker build -t $(DOCKER_IMAGE) .
	docker tag $(DOCKER_IMAGE) $(APP_NAME):latest
	@echo "✅ Docker image built: $(DOCKER_IMAGE)"

docker-run: ## Run Docker container
	@echo "Running Docker container..."
	docker run --rm -p 8080:8080 --name $(APP_NAME) $(DOCKER_IMAGE)

docker-dev: ## Run development environment with Docker Compose
	@echo "Starting development environment..."
	docker-compose --profile dev up --build

docker-prod: ## Run production environment with Docker Compose
	@echo "Starting production environment..."
	docker-compose --profile prod up --build -d

docker-monitoring: ## Start with monitoring
	@echo "Starting environment with monitoring..."
	docker-compose --profile monitoring up --build -d

docker-stop: ## Stop Docker Compose services
	@echo "Stopping Docker services..."
	docker-compose down

docker-clean: ## Clean Docker images and containers
	@echo "Cleaning Docker images and containers..."
	docker-compose down -v --rmi all --remove-orphans
	docker system prune -f

# Database
init-db: ## Initialize database schema
	@echo "Initializing database..."
	# Add your database initialization commands here
	@echo "✅ Database initialized"

migrate: ## Run database migrations
	@echo "Running database migrations..."
	# Add your migration commands here
	@echo "✅ Migrations complete"

# Documentation
docs: ## Generate API documentation
	@echo "Generating API documentation..."
	@if command -v swag >/dev/null 2>&1; then \
		swag init -g main.go -o ./docs; \
		echo "✅ API documentation generated in ./docs"; \
	else \
		echo "Installing swag..."; \
		go install github.com/swaggo/swag/cmd/swag@latest; \
		swag init -g main.go -o ./docs; \
		echo "✅ API documentation generated in ./docs"; \
	fi

swagger: docs ## Alias for docs

# Deployment
deploy-staging: ## Deploy to staging
	@echo "Deploying to staging..."
	# Add your staging deployment commands here
	@echo "✅ Deployed to staging"

deploy-prod: ## Deploy to production
	@echo "Deploying to production..."
	# Add your production deployment commands here
	@echo "✅ Deployed to production"

# Cleanup
clean: ## Clean build artifacts
	@echo "Cleaning build artifacts..."
	rm -rf bin/
	rm -rf coverage.out coverage.html
	rm -rf docs/
	go clean -cache
	@echo "✅ Cleanup complete"

# Health checks
health: ## Check application health
	@echo "Checking application health..."
	@curl -f http://localhost:8080/health || echo "❌ Application is not healthy"

# Quick commands
all: lint test build ## Run linting, tests, and build
ci: lint test security ## Run CI pipeline (lint, test, security)
quick: fmt lint test ## Quick development check

# Environment info
info: ## Show environment information
	@echo "=== Environment Information ==="
	@echo "App Name: $(APP_NAME)"
	@echo "Version: $(VERSION)"
	@echo "Build Time: $(BUILD_TIME)"
	@echo "Go Version: $(GO_VERSION)"
	@echo "Docker Image: $(DOCKER_IMAGE)"
	@echo "=============================="

# Log viewing
logs: ## View application logs
	@echo "Viewing application logs..."
	docker-compose logs -f app

logs-dev: ## View development logs
	@echo "Viewing development logs..."
	docker-compose logs -f app-dev