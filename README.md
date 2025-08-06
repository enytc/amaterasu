# Go 1.24 Project with Docker & DevContainer Support

A modern Go project template using Go 1.24.0 with comprehensive Docker support, DevContainer configuration, and development tools.

## 🚀 Features

- **Go 1.24.0** - Latest stable version with all new features
- **REST API** - Simple web server with health checks and user endpoints
- **Docker Support** - Multi-stage Dockerfile for production builds
- **DevContainer** - VS Code development container with pre-configured tools
- **Docker Compose** - Development, production, and monitoring environments
- **Hot Reload** - Air for development with live reloading
- **Code Quality** - Integrated linting, formatting, and security checks
- **Comprehensive Makefile** - Common development and deployment tasks
- **Health Checks** - Built-in health monitoring endpoints

## 📋 Prerequisites

- [Docker](https://www.docker.com/get-started) (20.10+)
- [Docker Compose](https://docs.docker.com/compose/) (2.0+)
- [Go](https://golang.org/dl/) (1.24.0+) - if running locally
- [Make](https://www.gnu.org/software/make/) - for using Makefile commands

## 🏗️ Project Structure

```
.
├── .devcontainer/          # VS Code DevContainer configuration
│   └── devcontainer.json
├── bin/                    # Compiled binaries (gitignored)
├── docs/                   # API documentation (generated)
├── scripts/                # Database and deployment scripts
├── tmp/                    # Temporary files for development
├── .air.toml              # Air configuration for hot reloading
├── .gitignore             # Git ignore patterns
├── docker-compose.yml     # Multi-environment Docker Compose
├── Dockerfile             # Multi-stage production build
├── go.mod                 # Go module definition
├── go.sum                 # Go module checksums
├── main.go                # Main application entry point
├── Makefile               # Development and deployment tasks
└── README.md              # Project documentation
```

## 🚀 Quick Start

### Option 1: Using DevContainer (Recommended)

1. **Open in VS Code with DevContainer extension**
   ```bash
   code .
   ```

2. **Reopen in Container** when prompted, or use Command Palette:
   - `Ctrl+Shift+P` → "Dev Containers: Reopen in Container"

3. **The container will automatically:**
   - Install Go 1.24 and development tools
   - Download dependencies
   - Configure VS Code with Go extensions

4. **Start the application:**
   ```bash
   make run
   # Or with hot reload:
   make dev
   ```

### Option 2: Local Development

1. **Clone and setup:**
   ```bash
   git clone <your-repo>
   cd golang-project
   make setup
   ```

2. **Run the application:**
   ```bash
   make run
   ```

### Option 3: Docker Development

1. **Start development environment:**
   ```bash
   make docker-dev
   ```

2. **Or start individual services:**
   ```bash
   docker-compose up --build
   ```

## 📡 API Endpoints

The application provides the following REST endpoints:

- `GET /` - Welcome message with API information
- `GET /health` - Health check endpoint
- `GET /api/users` - Get all users
- `GET /api/users/{id}` - Get user by ID

### Example Requests

```bash
# Health check
curl http://localhost:8080/health

# Get all users
curl http://localhost:8080/api/users

# Get specific user
curl http://localhost:8080/api/users/1
```

## 🛠️ Development Commands

The project includes a comprehensive Makefile with common development tasks:

```bash
# Show all available commands
make help

# Development setup
make setup              # Install development dependencies
make deps               # Download dependencies
make upgrade            # Upgrade dependencies

# Build and run
make build              # Build the application
make run                # Run locally
make dev                # Run with hot reload (Air)
make debug              # Run with debugger

# Testing
make test               # Run tests
make test-coverage      # Run tests with coverage report
make benchmark          # Run benchmarks

# Code quality
make lint               # Run linter
make fmt                # Format code
make vet                # Run go vet
make security           # Run security checks

# Docker operations
make docker-build       # Build Docker image
make docker-run         # Run Docker container
make docker-dev         # Start development environment
make docker-prod        # Start production environment
make docker-stop        # Stop all services
make docker-clean       # Clean Docker artifacts

# Documentation
make docs               # Generate API documentation
make swagger            # Alias for docs

# Utilities
make clean              # Clean build artifacts
make health             # Check application health
make info               # Show environment information
make logs               # View application logs
```

## 🐳 Docker Environments

### Development Environment
```bash
# Start with hot reload and debugging
make docker-dev

# Or manually:
docker-compose --profile dev up --build
```

### Production Environment
```bash
# Start production services with Nginx
make docker-prod

# Or manually:
docker-compose --profile prod up --build -d
```

### Monitoring Environment
```bash
# Start with Prometheus monitoring
make docker-monitoring

# Or manually:
docker-compose --profile monitoring up --build -d
```

## 🔧 Configuration

### Environment Variables

Create a `.env` file for local configuration:

```env
# Application
ENV=development
PORT=8080

# Database
POSTGRES_DB=golang_app
POSTGRES_USER=postgres
POSTGRES_PASSWORD=password

# Redis
REDIS_URL=redis://localhost:6379
```

### DevContainer Features

The DevContainer includes:

- Go 1.24.0 with all development tools
- Docker-in-Docker support
- Git integration
- VS Code extensions for Go development
- Automatic dependency installation
- Port forwarding for the application

## 🧪 Testing

```bash
# Run all tests
make test

# Run tests with coverage
make test-coverage

# Run benchmarks
make benchmark

# Run security checks
make security
```

## 📊 Code Quality

The project includes several code quality tools:

- **golangci-lint** - Comprehensive Go linter
- **go vet** - Go's built-in static analyzer
- **gofmt** - Code formatting
- **gosec** - Security scanner
- **Air** - Live reloading for development

## 🚀 Deployment

### Building for Production

```bash
# Build optimized binary
make build

# Build Docker image
make docker-build

# Deploy to staging
make deploy-staging

# Deploy to production
make deploy-prod
```

### Docker Image

The multi-stage Dockerfile creates optimized images:

- **Builder stage**: Full Go environment for compilation
- **Runtime stage**: Minimal Alpine Linux with security hardening
- **Non-root user**: Security-first approach
- **Health checks**: Built-in container health monitoring

## 🔍 Monitoring and Observability

The project includes monitoring capabilities:

- **Health endpoints** for load balancer checks
- **Prometheus metrics** (when monitoring profile is used)
- **Structured logging** with request middleware
- **Docker health checks** for container orchestration

## 📚 Go 1.24 Features

This project leverages Go 1.24.0 features:

- **Generic type aliases** - Full support for parameterized type aliases
- **Performance improvements** - 2-3% CPU overhead reduction
- **Enhanced tooling** - New `go` command features
- **Standard library additions** - New packages and improved APIs
- **WebAssembly improvements** - Better WASM support

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run tests and linting: `make ci`
5. Submit a pull request

## 📝 License

This project is licensed under the MIT License - see the LICENSE file for details.

## 🆘 Troubleshooting

### Common Issues

1. **Port already in use**
   ```bash
   # Check what's using port 8080
   lsof -i :8080
   # Kill the process or use a different port
   ```

2. **Docker permission issues**
   ```bash
   # Add user to docker group (Linux)
   sudo usermod -aG docker $USER
   # Restart your session
   ```

3. **Go module issues**
   ```bash
   # Clean module cache
   go clean -modcache
   # Re-download dependencies
   make deps
   ```

4. **DevContainer not starting**
   - Ensure Docker Desktop is running
   - Check Docker Desktop has enough resources allocated
   - Try rebuilding the container: `Ctrl+Shift+P` → "Dev Containers: Rebuild Container"

### Getting Help

- Check the [Go documentation](https://golang.org/doc/)
- Review [Docker Compose documentation](https://docs.docker.com/compose/)
- Open an issue in the repository

---

**Happy coding! 🎉**
