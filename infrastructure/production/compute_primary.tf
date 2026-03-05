# ==============================================================================
# AMATERASU INFRASTRUCTURE PRODUCTION - COMPUTE AUTOSCALING (PRIMARY)
# ==============================================================================
# This file defines the core Auto Scaling Groups (ASGs) for the AWS environment.
# We explicitly segment compute into 'Servers' (Control Plane) and 'Clients' (Data Plane).
# Following requirements, Servers run 3x t4g.small and Clients run 5x t4g.large.
# Instances are deployed rigidly into isolated private subnets.
# ==============================================================================

# ------------------------------------------------------------------------------
# AMI Data Source (Amazon Linux 2023 - ARM64/Graviton)
# ------------------------------------------------------------------------------
# We dynamically fetch the latest secure Amazon Linux 2023 image for ARM architecture
# to fully utilize the t4g (Graviton2) cost/performance benefits safely.
data "aws_ami" "al2023_arm64" {
  # Mandates the caller fetches the absolute latest available matching image.
  most_recent = true

  # Validates that we are legitimately sourcing from Amazon.
  owners = ["amazon"]

  # Filter the name rigidly to match specifically the standard AL2023 minimal package.
  filter {
    name   = "name"
    values = ["al2023-ami-2023.*-arm64"]
  }
}

# ------------------------------------------------------------------------------
# Server (Control Plane) Launch Template
# ------------------------------------------------------------------------------
# Defines the immutable configuration payload for booting new HashiStack leaders.
resource "aws_launch_template" "primary_servers" {
  # Names the template descriptively for easy version tracking in AWS.
  name_prefix = "amaterasu-server-template-"

  # Attaches the dynamically resolved ARM64 Amazon Linux image ID.
  image_id = data.aws_ami.al2023_arm64.id

  # Fulfills user requirement: "Servers will use ec2 3x t4g.small"
  instance_type = "t4g.small"

  # Applies the heavily restricted server boundary firewall explicitly.
  vpc_security_group_ids = [aws_security_group.primary_servers_sg.id]

  # Configuration for the root disk volumes.
  block_device_mappings {
    device_name = "/dev/xvda"
    ebs {
      # Utilizing gp3 for consistent baseline IOPS crucial for Vault/Consul IO syncs.
      volume_size = 50
      volume_type = "gp3"

      # CRITICAL: Ensures disk encryption at rest via KMS by default.
      encrypted             = true
      delete_on_termination = true
    }
  }

  # Injects the complex HashiStack bootstrapping logic dynamically via cloud-init.
  # This base64-encodes the local script so AWS can parse it during instance initialization.
  user_data = filebase64("${path.module}/scripts/server_bootstrap.sh")

  # Attaches the IAM profile required to survey the AWS API for Consul auto-clustering.
  iam_instance_profile {
    name = aws_iam_instance_profile.hashistack_node.name
  }

  # Captures AWS Session Manager context by ensuring instances mandate IMDSv2.
  # This defends heavily against SSRF (Server Side Request Forgery) attacks.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required" # Enforces IMDSv2
    http_put_response_hop_limit = 1
  }

  tags = { Name = "amaterasu-launch-template-servers" }
}

# ------------------------------------------------------------------------------
# Server (Control Plane) Auto Scaling Group
# ------------------------------------------------------------------------------
# Provisions and heals the 3 expected control plane instances automatically.
resource "aws_autoscaling_group" "primary_servers_asg" {
  # Descriptively naming the ASG for CloudWatch dashboard metrics clarity.
  name = "amaterasu-primary-servers-asg"

  # Bounds the ASG solely within the zero-trust private network layer.
  vpc_zone_identifier = module.network_primary.private_subnet_ids

  # Per requirement: Maintain exactly 3 instances for Raft Consensus quorum.
  desired_capacity = 3
  min_size         = 3
  max_size         = 3

  # Hooking up the immutable launch template configuration.
  launch_template {
    id = aws_launch_template.primary_servers.id
    # Requires ASG to utilize the most up-to-date version of the template automatically.
    version = "$Latest"
  }

  # Propagates naming dynamically to every spawned EC2 instance.
  tag {
    key                 = "Name"
    value               = "amaterasu-primary-server-node"
    propagate_at_launch = true
  }
}

# ------------------------------------------------------------------------------
# Client (Data Plane/Workers) Launch Template
# ------------------------------------------------------------------------------
# Outlines the configuration for the heavy-lifting Nomad nodes.
resource "aws_launch_template" "primary_clients" {
  name_prefix = "amaterasu-client-template-"
  image_id    = data.aws_ami.al2023_arm64.id

  # Fulfills user requirement: "Clients/Nodes will use ec2 5x t4g.large"
  instance_type = "t4g.large"

  # Attaches the worker-specific firewall definitions explicitly.
  vpc_security_group_ids = [aws_security_group.primary_clients_sg.id]

  # Worker nodes require substantially more local disk cache for Docker container imaging.
  block_device_mappings {
    device_name = "/dev/xvda"
    ebs {
      # Expanding capacity natively to prevent Node out-of-disk events during scaling.
      volume_size = 100
      volume_type = "gp3"

      # Storage encryption remains enforced for compliance parameters.
      encrypted             = true
      delete_on_termination = true
    }
  }

  # Injects the worker orchestration execution payload directly into boot.
  user_data = filebase64("${path.module}/scripts/client_bootstrap.sh")

  # Applies the shared structural identity so clients can find the server leaders.
  iam_instance_profile {
    name = aws_iam_instance_profile.hashistack_node.name
  }

  # Repeating the IMDSv2 SSRF mitigation defensively.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  tags = { Name = "amaterasu-launch-template-clients" }
}

# ------------------------------------------------------------------------------
# Client (Data Plane/Workers) Auto Scaling Group
# ------------------------------------------------------------------------------
# Distributes worker resources linearly across the private availability zones.
resource "aws_autoscaling_group" "primary_clients_asg" {
  name = "amaterasu-primary-clients-asg"

  # Deploying into our mathematically isolated private bounds.
  vpc_zone_identifier = module.network_primary.private_subnet_ids

  # Requirement check: "Clients/Nodes will use ec2 5x"
  # This provides the vast pool of execution contexts across regions.
  desired_capacity = 5
  min_size         = 5
  max_size         = 10 # Allow slight upwards bursting threshold linearly.

  launch_template {
    id      = aws_launch_template.primary_clients.id
    version = "$Latest"
  }

  tag {
    key                 = "Name"
    value               = "amaterasu-primary-client-node"
    propagate_at_launch = true
  }
}
