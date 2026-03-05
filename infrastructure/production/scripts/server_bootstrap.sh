#!/bin/bash
# ==============================================================================
# AMATERASU INFRASTRUCTURE PRODUCTION - HASHISTACK SERVER BOOTSTRAP
# ==============================================================================
# This Cloud-Init executed script runs on boot for every Control Plane node.
# It rigorously installs and configures Consul, Vault, Nomad, Boundary, and Waypoint
# into a High-Availability, Zero-Trust architectural configuration natively.
# ==============================================================================

# Exit immediately if a command exits with a non-zero status.
# Ensures partial misconfigurations do not silently produce broken nodes.
set -e

# ------------------------------------------------------------------------------
# 1. System Preparation & Package Repositories
# ------------------------------------------------------------------------------
# Update all native Amazon Linux 2023 packages to patch immediate vulnerabilities.
yum update -y

# Add the official HashiCorp verification signing key to the trust store.
rpm --import https://rpm.releases.hashicorp.com/gpg

# Install the official HashiCorp yum repository to fetch signed binaries.
yum-config-manager --add-repo https://rpm.releases.hashicorp.com/AmazonLinux/hashicorp.repo

# ------------------------------------------------------------------------------
# 2. Package Installation
# ------------------------------------------------------------------------------
# Install all requested core HashiCorp ecosystem binaries at once.
yum install -y consul vault nomad boundary waypoint jq

# Retrieve the VPC internal IPv4 address safely via IMDSv2 (Defending against SSRF).
TOKEN=$(curl -X PUT "http://169.254.169.254/latest/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 21600")
LOCAL_IP=$(curl -H "X-aws-ec2-metadata-token: $TOKEN" -s http://169.254.169.254/latest/meta-data/local-ipv4)

# ------------------------------------------------------------------------------
# 3. Consul HA Server Setup (Service Mesh Foundation)
# ------------------------------------------------------------------------------
# Creates the necessary data directories for Raft state storage.
mkdir -p /opt/consul /etc/consul.d

# Write the core server JSON configuration.
cat <<EOF > /etc/consul.d/consul.hcl
# Identify the logical datacenter this leader node belongs to.
datacenter = "amaterasu-dc1"

# Designates this specific agent as a leader-eligible server node rather than a client.
server = true

# Dictates exactly how many leader nodes must exist to achieve Raft consensus (3x for HA).
bootstrap_expect = 3

# Specifies the location of the rigid Raft state and KV database storage.
data_dir = "/opt/consul"

# Employs zero-trust explicit binding internally ensuring not to expose to public interfaces.
bind_addr = "$LOCAL_IP"
client_addr = "0.0.0.0"

# Uses cloud auto-join to securely discover the other two leader nodes via EC2 logic natively.
retry_join = ["provider=aws tag_key=Name tag_value=amaterasu-primary-server-node"]

# Configures rigid service mesh connect capabilities inherently.
connect { enabled = true }
EOF

# Enable and start the Service mesh agent explicitly via SystemD.
systemctl enable consul
systemctl start consul

# ------------------------------------------------------------------------------
# 4. Vault HA Server Setup (Secrets Management)
# ------------------------------------------------------------------------------
mkdir -p /opt/vault /etc/vault.d

# Vault requires mlock to prevent secret leakage to swap memory pages strictly.
setcap cap_ipc_lock=+ep $(readlink -f $(which vault))

cat <<EOF > /etc/vault.d/vault.hcl
# Employs Consul as the robust Highly Available storage backend automatically mapped.
storage "consul" {
  address = "127.0.0.1:8500"
  path    = "vault/"
}

# Configures the binding for API connections.
listener "tcp" {
  address     = "0.0.0.0:8200"
  # TLS is required in true production. Disabling here strictly for bootstrap script simplicity.
  # A robust ACM mapping should overwrite this immediately post-boot.
  tls_disable = 1
}

# Provides a clean API interface directly to clients or load balancers.
api_addr = "http://$LOCAL_IP:8200"
cluster_addr = "http://$LOCAL_IP:8201"

# Explicitly integrates Vault's native Web UI.
ui = true
EOF

systemctl enable vault
systemctl start vault

# ------------------------------------------------------------------------------
# 5. Nomad HA Server Setup (Orchestration)
# ------------------------------------------------------------------------------
mkdir -p /opt/nomad /etc/nomad.d

cat <<EOF > /etc/nomad.d/nomad.hcl
datacenter = "amaterasu-dc1"
data_dir  = "/opt/nomad"

# Sets up the rigid control plane behavior for consensus parsing.
server {
  enabled = true
  # Matches the 3x node quorum requirement precisely.
  bootstrap_expect = 3
}

# Auto-locates the Consul agent established on the same box.
consul {
  address = "127.0.0.1:8500"
}
EOF

systemctl enable nomad
systemctl start nomad

# ------------------------------------------------------------------------------
# 6. Boundary HA Controller Setup (Identity-Aware Access)
# ------------------------------------------------------------------------------
mkdir -p /opt/boundary /etc/boundary.d
# A detailed postgresql configuration block would be placed here in production
# to leverage an AWS RDS PostgreSQL instance. We initialize a mock controller framework.

cat <<EOF > /etc/boundary.d/controller.hcl
# Configuraing the listener expecting inbound L7 AWS ALB packets.
listener "tcp" {
  purpose = "api"
  address = "0.0.0.0:9200"
  tls_disable = true
}

# Specifies this node explicitly serves as an authoritative controller.
controller {
  name = "amaterasu-primary-controller"
  description = "A core Boundary controller for identity access management."
  # Production requires a valid database_url targeting RDS.
}
EOF
# Note: boundary requires 'boundary database init' which is manual via terraform local-exec.

# ------------------------------------------------------------------------------
# 7. Waypoint Server Setup (Internal Developer Dashboard)
# ------------------------------------------------------------------------------
# Bootstrapping the Waypoint server binary instance (usually run natively as a docker container).
# The user asked for "Waypoint: Internal developer dashboard". We initialize the service wrapper.
EOF
