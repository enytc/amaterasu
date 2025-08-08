.PHONY: help code setup deps upgrade build run lint fmt vet docker-env docker-build docker-stop docker-clean info

# Variables
APP_NAME := amaterasu
VERSION := $(shell git describe --tags --always --dirty)
BUILD_TIME := $(shell date -u '+%Y-%m-%d_%H:%M:%S')
GO_VERSION := 1.24.0
DOCKER_IMAGE := $(APP_NAME):$(VERSION)
DOCKER_REGISTRY := 0.0.0.0:5000

# Default target
help: ## Show this help message
	@echo "Available commands:"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

# Development
code: ## Open Code Editor
  @code .

setup: ## Install development dependencies
	@echo "Setting up development environment..."
	@framework/scripts/setup.sh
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

# Docker
docker-env: ## Run docker apps
		  @docker-compose up --abort-on-container-exit --remove-orphans

docker-build: ## Build Docker image
	@echo "Building Docker image..."
	docker build -t $(DOCKER_IMAGE) .
	docker tag $(DOCKER_IMAGE) $(APP_NAME):latest
	@echo "✅ Docker image built: $(DOCKER_IMAGE)"

docker-stop: ## Stop Docker Compose services
	@echo "Stopping Docker services..."
	docker-compose down

docker-clean: ## Clean Docker images and containers
	@echo "Cleaning Docker images and containers..."
	docker-compose down -v --rmi all --remove-orphans
	docker system prune -f

# Environment info
info: ## Show environment information
	@echo "=== Environment Information ==="
	@echo "App Name: $(APP_NAME)"
	@echo "Version: $(VERSION)"
	@echo "Build Time: $(BUILD_TIME)"
	@echo "Go Version: $(GO_VERSION)"
	@echo "Docker Image: $(DOCKER_IMAGE)"
	@echo "=============================="
