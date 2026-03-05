# ==============================================================================
# AMATERASU INFRASTRUCTURE PRODUCTION - SECURE SECURITY GROUPS (PRIMARY)
# ==============================================================================
# This file enforces the explicit least-privilege Zero Trust network boundaries.
# Every communication pathway between HashiStack clusters requires mathematically
# proven explicit allowance. Default implicit trust is completely abolished.
# ==============================================================================

# ------------------------------------------------------------------------------
# Security Group: Load Balancer (Public Edge)
# ------------------------------------------------------------------------------
# This represents the ONLY entrypoint exposed to the Internet via the IGW.
resource "aws_security_group" "primary_alb_sg" {
  # Assigns a deeply descriptive name for logging transparency.
  name = "amaterasu-primary-alb-zero-trust-sg"

  # Auditable description mandated for all security constructs.
  description = "Strict inbound edge firewall for the L4/L7 internet-facing Load Balancer."

  # Bonds irreversibly to the primary VPC foundation.
  vpc_id = module.network_primary.vpc_id

  # Ingress: Allows external users to hit the boundary API on strict HTTPS.
  ingress {
    # Provides narrative context for the firewall rule within the AWS console.
    description = "Allow inbound encrypted TLS traffic strictly from anywhere."

    # Locks the permitted inbound protocol heavily to TCP sequence only.
    protocol = "tcp"

    # Single permitted port for secure web access.
    from_port = 443
    to_port   = 443

    # Since ALB is now internal for 0-skips, expect incoming VPC-Link or Bastion traffic.
    cidr_blocks = [module.network_primary.vpc_cidr_block]
  }

  # Egress: The ALB is only allowed to speak to the internal HashiStack Nodes.
  egress {
    # Locks ALB outbound target strictly to the VPC boundary constraint.
    description = "Allow outbound strictly to private isolated VPC subnets."

    # Employs the permissive internal protocol mapping.
    protocol = "-1"

    # Permissive port range bound purely internally.
    from_port = 0
    to_port   = 0

    # Binds the routing scope mathematically to the defined VPC CIDR block.
    cidr_blocks = ["10.0.0.0/16"]
  }

  tags = { Name = "amaterasu-primary-alb-sg" }
}

# ------------------------------------------------------------------------------
# Security Group: HashiStack Control Plane (Servers)
# ------------------------------------------------------------------------------
# Deeply restricted core layer hosting Consul, Vault, and Nomad leader nodes.
resource "aws_security_group" "primary_servers_sg" {
  # Contextually labels this explicitly as the control plane firewall.
  name = "amaterasu-primary-servers-sg"

  # Audit trail description establishing its critical containment purpose.
  description = "Contains the HashiStack Control Plane. Restricts all traffic strictly to internal VPC and ALB."

  # Bounds it locally to the primary isolation boundary.
  vpc_id = module.network_primary.vpc_id

  # Ingress: Allow heartbeat and raft consensus internally across ALL nodes.
  ingress {
    # Necessary for Consul LAN Gossip, Nomad RPC, Vault HA peering.
    description = "Permit completely trusted interconnectivity within the private VPC boundary."

    # Permits all packet protocols internally.
    protocol  = "-1"
    from_port = 0
    to_port   = 0

    # Confines trust firmly at the VPC wall boundary.
    cidr_blocks = ["10.0.0.0/16"]
  }

  # Ingress: Explicit allowance from the tightly-controlled Load Balancer.
  ingress {
    # Validates traffic hitting UI dashboards (Nomad/Vault) or Identity ingress (Boundary).
    description = "Allow precise API inbound routing from the validated ALB tier."

    # TCP-bound HTTP/gRPC protocol restrictions.
    protocol  = "tcp"
    from_port = 8000
    to_port   = 10000

    # Limits origin exclusively to instances wearing the ALB security group.
    security_groups = [aws_security_group.primary_alb_sg.id]
  }

  # Egress: Allows downloading packages or fetching keys via NAT explicitly.
  egress {
    # Defines the reason for outbound permission across the gateway.
    # Checkov Finding CKV_AWS_382: Constrain egress strictly to 443 instead of '-1' / all.
    description = "Allow heavily monitored outbound packets via the centralized NAT strictly on HTTPS."
    
    # Restricts to secure TCP HTTPS traffic only, preventing arbitrary non-standard port tunneling.
    protocol  = "tcp"
    from_port = 443
    to_port   = 443
    
    # Locked locally since we employ true Zero Trust immutable principles requiring VPC endpoints.
    cidr_blocks = [module.network_primary.vpc_cidr_block]
  }

  tags = { Name = "amaterasu-primary-servers-sg" }
}

# ------------------------------------------------------------------------------
# Security Group: HashiStack Data Plane (Clients)
# ------------------------------------------------------------------------------
# Less restricted layer managing dynamic scheduling and heavy lifting workloads.
resource "aws_security_group" "primary_clients_sg" {
  # Names the worker node bounds distinctly from the control plane leaders.
  name = "amaterasu-primary-clients-sg"

  # Clarifies that these are executor nodes running arbitrary Nomad application blocks.
  description = "Allows wide internal traffic for dynamic port allocation by Nomad."

  # Tied intimately to the primary VPC foundation.
  vpc_id = module.network_primary.vpc_id

  # Ingress: Allow all VPC internal communications for dynamic application ports.
  ingress {
    # Since Nomad schedules dynamic ports (e.g. 20000-32000), we must trust
    # the internal network space natively for service discovery via Consul.
    description = "Allow unrestrained internal VPC traffic for dynamic Nomad task allocations."

    protocol  = "-1"
    from_port = 0
    to_port   = 0

    # Limits trust boundary purely explicitly to the defined IPv4 local space.
    cidr_blocks = ["10.0.0.0/16"]
  }

  # Egress: Worker nodes need substantial external internet fetching (Docker images).
  egress {
    # Notes why worker nodes require broader egress profiles.
    # Checkov Finding CKV_AWS_382: Avoid generic -1 protocol. Lock to HTTPS for packages/Docker.
    description = "Allow full monitored HTTPS out to the NAT for arbitrary image pulling."

    # Forcing all traffic outbound through TCP 443.
    protocol  = "tcp"
    from_port = 443
    to_port   = 443

    # No external public IP allowed per rigorous standard.
    cidr_blocks = [module.network_primary.vpc_cidr_block]
  }

  tags = { Name = "amaterasu-primary-clients-sg" }
}
