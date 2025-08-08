#### Build stage ####

# Build arguments
ARG APP_ENV=production

# Build image
FROM golang:1.24.0-alpine AS builder

# Install git and ca-certificates (needed to fetch dependencies)
RUN apk update && apk add --no-cache git ca-certificates tzdata && update-ca-certificates

# Set the working directory
WORKDIR /app

# Copy go mod and sum files
COPY go.mod go.sum ./

# Download dependencies
RUN go mod download

# Copy the source code
COPY . .

# Build the application
RUN CGO_ENABLED=0 GOOS=linux go build -a -installsuffix cgo -o main .

#### Production stage ####

# Production image
FROM alpine:latest

# Install ca-certificates
RUN apk --no-cache add ca-certificates

# Install and configure tini
ENV TINI_VERSION=v0.19.0

ADD https://github.com/krallin/tini/releases/download/${TINI_VERSION}/tini /tini

RUN chmod +x /tini

# Create a non-root user
RUN adduser -D -s /bin/sh appuser

# Application environment
ENV APP_ENV $APP_ENV

# Set the working directory
WORKDIR /root/

# Copy the binary from the builder stage
COPY --from=builder /app/main .

# Change ownership to appuser
RUN chown appuser:appuser main

# Switch to non-root user
USER appuser

# Expose port from environment variable
EXPOSE $PORT

# Entrypoint definition
ENTRYPOINT ["/tini", "--"]

# Command to run the executable
CMD ["./main"]