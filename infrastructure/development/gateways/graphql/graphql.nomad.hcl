# ==============================================================================
# AMATERASU INFRASTRUCTURE DEVELOPMENT - GRAPHQL NOMAD JOB SPEC
# ==============================================================================
# This is a Terraform-templated Nomad job definition for the GraphQL gateway.
# It defines the container specification, network exposure, and the environment.
# Since it's development, it relies on static port binding to localhost.
# ==============================================================================

# ------------------------------------------------------------------------------
# Job Definition
# ------------------------------------------------------------------------------
# The 'job' stanza identifies the application structure in the Nomad scheduler.
job "gateways-graphql" {
  # Assigns this job to the default local datacenter 'dc1'.
  datacenters = ["dc1"]

  # Specifies that this is a long-running 'service' rather than a 'batch' job.
  # This guarantees it's persistently scheduled and monitored for restarts.
  type = "service"

  # ----------------------------------------------------------------------------
  # Group Definition
  # ----------------------------------------------------------------------------
  # A 'group' represents a set of related tasks aiming to run on the same node.
  group "api" {
    # Allocates exactly 1 instance for local development testing.
    count = 1

    # Defines the network allocation, ensuring a static port mapping exists
    # between the container's internal listener and the host machine.
    network {
      # The 'http' labeled network port is statically assigned to 8881
      # to ensure it can be reliably reached via localhost:8881 by browsers.
      port "http" {
        to     = 8881
        static = 8881
      }
    }

    # --------------------------------------------------------------------------
    # Task Definition
    # --------------------------------------------------------------------------
    # The 'task' stanza defines the individual execution unit (the docker container).
    task "server" {
      # Specifies 'docker' as the runtime engine executing the image.
      driver = "docker"

      # The 'config' block applies specific rules specifically to Docker.
      config {
        # The image target requested by the user: our locally built development image.
        image = "amaterasu:dev"

        # Explicitly forward the matched 'http' network port specified above.
        ports = ["http"]
      }

      # ------------------------------------------------------------------------
      # Environment Loading
      # ------------------------------------------------------------------------
      # The 'template' block writes configuration data to a local file before the task starts.
      template {
        # We define raw configuration data dynamically constructed by Terraform's template parser.
        # It injects all shared variables and custom runtime tags explicitly.
        data = <<EOH
# Inject global shared vars parsed from Terraform locally.
${env_vars}

# Specific overrides for the GraphQL execution context
SERVICE_TYPE=graphql
SERVICE_NAME=gateways.graphql
GATEWAY_NAME=graphql
EOH
        # Renders the injected text directly to the file '.env' inside the container.
        destination = "local/.env"

        # Evaluates the rendered file as an explicit environment file for the docker process.
        # This securely satisfies the exact request to populate job-level env vars.
        env = true
      }
    }
  }
}
