#!/bin/bash
# ==============================================================================
# AMATERASU INFRASTRUCTURE PRODUCTION - HASHISTACK CLIENT BOOTSTRAP
# ==============================================================================
# Cloud-Init script for the Data Plane nodes (5x t4g.large). Installs and
# registers the agents tightly to the discovered server control plane securely.
# ==============================================================================
set -e

yum update -y
rpm --import https://rpm.releases.hashicorp.com/gpg
yum-config-manager --add-repo https://rpm.releases.hashicorp.com/AmazonLinux/hashicorp.repo
yum install -y consul nomad docker jq

# Implements Docker engine configuration (Required explicitly for Nomad to run containers).
systemctl enable docker
systemctl start docker

# IMDSv2 retrieval to secure local IP bindings robustly.
TOKEN=$(curl -X PUT "http://169.254.169.254/latest/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 21600")
LOCAL_IP=$(curl -H "X-aws-ec2-metadata-token: $TOKEN" -s http://169.254.169.254/latest/meta-data/local-ipv4)

# ------------------------------------------------------------------------------
# Consul Client Configuration (Service Discovery Edge)
# ------------------------------------------------------------------------------
mkdir -p /opt/consul /etc/consul.d

cat <<EOF > /etc/consul.d/consul.hcl
datacenter = "amaterasu-dc1"
data_dir = "/opt/consul"

# Crucially tells Consul this is a passive worker matching service DNS, not a leader.
server = false
bind_addr = "$LOCAL_IP"

# Employs the identical EC2 tag lookup to auto-locate the control plane leaders.
retry_join = ["provider=aws tag_key=Name tag_value=amaterasu-primary-server-node"]
EOF

systemctl enable consul
systemctl start consul

# ------------------------------------------------------------------------------
# Nomad Client Configuration (Execution Context)
# ------------------------------------------------------------------------------
mkdir -p /opt/nomad /etc/nomad.d

cat <<EOF > /etc/nomad.d/nomad.hcl
datacenter = "amaterasu-dc1"
data_dir  = "/opt/nomad"

# Denotes exactly that this node exists purposely to execute jobs safely.
client {
  enabled = true
}

# Hooks into the local Consul client so it knows where to register workloads natively.
consul {
  address = "127.0.0.1:8500"
}
EOF

systemctl enable nomad
systemctl start nomad
