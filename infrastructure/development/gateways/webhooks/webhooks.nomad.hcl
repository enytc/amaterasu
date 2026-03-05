# ==============================================================================
# AMATERASU INFRASTRUCTURE DEVELOPMENT - WEBHOOKS NOMAD JOB SPEC
# ==============================================================================
# This is a Terraform-templated Nomad job definition for the Webhooks gateway.
# It parallels the GraphQL job but operates on a distinct port (8882) to avert collisions.
# ==============================================================================

# ------------------------------------------------------------------------------
# Job Definition
# ------------------------------------------------------------------------------
# Defining a unique name for the Nomad cluster scheduler.
job "gateways-webhooks" {
  # Operates strictly inside the 'dc1' local development environment.
  datacenters = ["dc1"]

  # Enforces continuous execution and resilience against failures.
  type = "service"

  # ----------------------------------------------------------------------------
  # Group Definition
  # ----------------------------------------------------------------------------
  # Groups ensure atomic deployments for cohesive tasks.
  group "api" {
    # Running exactly one development replica locally.
    count = 1

    # Configuring the network listener block for external connections.
    network {
      # Using a unique port '8882' since 8881 is assigned to GraphQL.
      # Binds internally and statically to the host interface.
      port "http" {
        to     = 8882
        static = 8882
      }
    }

    # --------------------------------------------------------------------------
    # Task Definition
    # --------------------------------------------------------------------------
    # Details the execution environment configuration for the payload.
    task "server" {
      # We rely on the Docker container runtime.
      driver = "docker"

      # Pass constraints and specs required by Docker logic.
      config {
        # Targets the exact local development image requested.
        image = "amaterasu:dev"

        # Links the container listening port block labelled 'http'.
        ports = ["http"]
      }

      # ------------------------------------------------------------------------
      # Environment Loading
      # ------------------------------------------------------------------------
      # Writing down local .env properties via template data blocks.
      template {
        # Interpolate the terraform variables mapped specifically for the Webhook context.
        # Reusing the shared configs populated from the root .env.development.
        data = <<EOH
# Inject global shared vars parsed from Terraform locally.
${env_vars}

# Specific overrides for the Webhooks execution context as requested
SERVICE_TYPE=webhooks
SERVICE_NAME=gateways.webhooks
GATEWAY_NAME=webhooks
# Override root port with our unique static port
PORT=8882
EOH
        # Writes output to the default working context inside the container.
        destination = "local/.env"

        # Explicitly treats the generated file as an environment file at startup.
        env = true
      }
    }
  }
}
