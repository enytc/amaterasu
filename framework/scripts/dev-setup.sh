#!/usr/bin/env bash
#
# Development Environment Setup Script
#
# Purpose:
#   Installs necessary system tools and dependencies for the development environment.
#   Designed to run inside the DevContainer or on a fresh CI/CD runner.
#

set -e

echo "Setting up dev environment..."

# 1. System Updates
# Update apt repositories and upgrade installed packages for security.
apt-get update && apt-get upgrade -y

# 2. Tool Installation
# shfmt: Shell script formatter
# cloc: Count Lines of Code (utility)
apt-get install -y shfmt

# 3. Node.js Tools
# Update npm to latest to avoid legacy issues.
npm install -g npm@latest

# Install global utilities
npm install -g cloc

# 4. Project Dependencies
# Install Node.js packages defined in package.json
npm install

echo "Dev environment setup complete."
