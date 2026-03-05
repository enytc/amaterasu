# ==============================================================================
# AMATERASU INFRASTRUCTURE DEVELOPMENT - TERRAFORM LOCALS
# ==============================================================================
# This file holds the local variables necessary for the development environment.
# Specifically, it loads the '.env.development' configuration, bringing in shared
# variables that feed into Nomad job's templates, satisfying the rule of shared
# application parameters without repetitive blocks.
# ==============================================================================

# ------------------------------------------------------------------------------
# Local Variables Block
# ------------------------------------------------------------------------------
# The locals block is used to store calculated values and referenced files
# at runtime. Keeping them here avoids hardcoding across multiple job files.
locals {
  # The env_content local variable reads the entire configuration from /.env.development.
  # This enables us to inject the full configuration string directly into Nomad's env true template.
  # Using the file() function lets us securely slurp the file inside Terraform.
  # We use path.root to construct a relative filesystem leap over the workspaces hierarchy.
  env_content = file("${path.root}/../../.env.development")
}
