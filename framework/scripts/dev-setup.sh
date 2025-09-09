#!/usr/bin/env bash

set -e

echo "Setting up dev environment..." &&

  # Update package list
  apt upgrade && apt update &&

  # Install shfmt
  apt-get install -y shfmt &&

  # Install tilt
  curl -fsSL https://raw.githubusercontent.com/tilt-dev/tilt/master/scripts/install.sh | bash &&
  echo "✅ Setup completed \o/"
