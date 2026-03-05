# ==============================================================================
# AMATERASU INFRASTRUCTURE DEVELOPMENT - TERRAFORM MAIN
# ==============================================================================
# This file serves as the main entry point for the development infrastructure.
# It defines the required providers for the development environment.
# Since this is local, we rely primarily on the Nomad provider.
# ==============================================================================

# ------------------------------------------------------------------------------
# Provider Constraints
# ------------------------------------------------------------------------------
# We use the terraform block to define constraints and required providers,
# ensuring the correct version of HashiCorp's Nomad is used.
terraform {
  # Define the required version for terraform itself.
  # This provides safety and prevents syntactical issues with older CLI versions.
  required_version = ">= 1.5.0"

  # Define the specific providers required by this root module.
  required_providers {
    # The 'nomad' provider is necessary to communicate with the complete HashiStack.
    # We use community Hashicorp official module.
    nomad = {
      # The source indicates where to fetch the provider plugin.
      source = "hashicorp/nomad"
      # The version acts as a lock to prevent unexpected API updates from breaking our jobs.
      version = "~> 2.1"
    }
  }
}

# ------------------------------------------------------------------------------
# Nomad Provider Configuration
# ------------------------------------------------------------------------------
# Configures the connection to the Nomad cluster.
# For local development, Nomad runs on localhost.
provider "nomad" {
  # The address of the locally running Nomad agent with development mode.
  # We use the default local address 'http://127.0.0.1:4646' where Dev agent listens.
  address = "http://127.0.0.1:4646"
}
