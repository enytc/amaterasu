#!/usr/bin/env bash

set -e

echo "Setting up dev environment..." &&

  # Update package list
  apt upgrade && apt update &&

  # Install shfmt
  apt-get install -y shfmt &&

  # Update npm to the latest version
  npm install -g npm@latest &&

  # Install code line counter
  npm install -g cloc &&

  # Install npm dependencies
  npm install
