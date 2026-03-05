# ==============================================================================
# AMATERASU INFRASTRUCTURE DEVELOPMENT - NOMAD JOBS
# ==============================================================================
# This file declares the HashiCorp Nomad jobs to be scheduled by Terraform.
# It maps the resource definitions to their respective templated job specifications.
# It uses the template engine to inject shared context from .env.development.
# ==============================================================================

# ------------------------------------------------------------------------------
# Gateways: GraphQL
# ------------------------------------------------------------------------------
# Registers the GraphQL gateway into the local development cluster environment.
# This aligns with our first required persistent test service.
resource "nomad_job" "graphql" {
  # Parses the local Nomad job specification HCL template.
  # Dynamically substitutes the 'env_vars' placeholder inside the data block
  # with the aggregated multiline configuration string stored in the local.env_content.
  # This provides the shared application state variables.
  jobspec = templatefile("${path.module}/gateways/graphql/graphql.nomad.hcl", {
    env_vars = local.env_content
  })
}

# ------------------------------------------------------------------------------
# Gateways: Webhooks
# ------------------------------------------------------------------------------
# Registers the Webhooks gateway into the local development cluster.
# This represents the second tier of external-facing ingress controllers.
resource "nomad_job" "webhooks" {
  # Instantiates the secondary gateway using the uniquely defined Webhooks properties.
  # We reuse the exact same injected global variables local.env_content for absolute consistency.
  # The webhooks.nomad.hcl relies on differing ports internally configured.
  jobspec = templatefile("${path.module}/gateways/webhooks/webhooks.nomad.hcl", {
    env_vars = local.env_content
  })
}
