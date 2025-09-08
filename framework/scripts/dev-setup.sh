#!/usr/bin/env bash

set -e

echo "Setting up dev environment..." &&

# Update package list
apt upgrade && apt update &&

# Install tilt
curl -fsSL https://raw.githubusercontent.com/tilt-dev/tilt/master/scripts/install.sh | bash &&

# Install bun
curl -fsSL https://bun.com/install | bash -s "bun-v1.2.20" &&

echo "✅ Setup completed \o/"
