#!/usr/bin/env bash
# One-command deploy of Campus Pulse to EC2. Run it in AWS CloudShell (already authenticated):
#
#   git clone https://github.com/ahmadj3000/campus-pulse.git && bash campus-pulse/deploy/aws-launch.sh
#
# It creates (or reuses): a key pair, a security group (HTTP/HTTPS), an Ubuntu 24.04 t3.micro
# instance whose first boot runs deploy/setup-ec2.sh, and an Elastic IP. Then it waits until the
# site answers and prints the URL. Nothing to click, no SSH needed.
#
# Optional environment variables:
#   REGION          default eu-central-1
#   REPO_URL        default https://github.com/ahmadj3000/campus-pulse.git
#   INSTANCE_TYPE   default t3.micro
#   SQS_QUEUE_URL   enable emailed verification codes (see deploy/AWS.md); empty = codes in the log
#   ALLOW_SSH_FROM  CIDR allowed to SSH, e.g. 203.0.113.7/32 (default: no SSH)
#   NO_EIP=1        skip the Elastic IP (the public IP then changes if the instance is stopped)
set -euo pipefail

REGION=${REGION:-${AWS_REGION:-eu-central-1}}
REPO_URL=${REPO_URL:-https://github.com/ahmadj3000/campus-pulse.git}
INSTANCE_TYPE=${INSTANCE_TYPE:-t3.micro}
SQS_QUEUE_URL=${SQS_QUEUE_URL:-}
ALLOW_SSH_FROM=${ALLOW_SSH_FROM:-}
NO_EIP=${NO_EIP:-}
NAME=campus-pulse
KEY_NAME=campus-pulse-key
SG_NAME=campus-pulse-web
export AWS_PAGER=""

aws() { command aws --region "$REGION" "$@"; }
log() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mError: %s\033[0m\n' "$*" >&2; exit 1; }

command -v aws >/dev/null || die "AWS CLI not found. Run this in AWS CloudShell."
ACCOUNT=$(aws sts get-caller-identity --query Account --output text) || die "Not signed in to AWS."
log "Account $ACCOUNT, region $REGION"

# ---- Already deployed? -------------------------------------------------------
EXISTING=$(aws ec2 describe-instances \
  --filters "Name=tag:Name,Values=$NAME" "Name=instance-state-name,Values=pending,running,stopping,stopped" \
  --query 'Reservations[].Instances[].InstanceId' --output text)
if [[ -n "$EXISTING" && "$EXISTING" != "None" ]]; then
  IP=$(aws ec2 describe-instances --instance-ids "$EXISTING" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
  echo "An instance named '$NAME' already exists ($EXISTING, IP $IP)."
  echo "Site: http://$IP   To start over: bash deploy/aws-teardown.sh, then run this again."
  exit 0
fi

# ---- Ubuntu 24.04 AMI --------------------------------------------------------
AMI=$(aws ssm get-parameter \
  --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id \
  --query Parameter.Value --output text)
log "Ubuntu 24.04 AMI: $AMI"

# ---- Key pair (only needed if you ever want to SSH in) -----------------------
if ! aws ec2 describe-key-pairs --key-names "$KEY_NAME" >/dev/null 2>&1; then
  log "Creating key pair $KEY_NAME (saved to ~/$KEY_NAME.pem in CloudShell)"
  aws ec2 create-key-pair --key-name "$KEY_NAME" --key-type rsa --key-format pem \
    --query KeyMaterial --output text > "$HOME/$KEY_NAME.pem"
  chmod 400 "$HOME/$KEY_NAME.pem"
fi

# ---- Security group in the default VPC ---------------------------------------
VPC=$(aws ec2 describe-vpcs --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)
[[ "$VPC" != "None" ]] || die "No default VPC in $REGION. Create one in the VPC console (Actions -> Create default VPC)."
SG=$(aws ec2 describe-security-groups --filters "Name=group-name,Values=$SG_NAME" "Name=vpc-id,Values=$VPC" \
  --query 'SecurityGroups[0].GroupId' --output text)
if [[ "$SG" == "None" ]]; then
  log "Creating security group $SG_NAME (ports 80, 443)"
  SG=$(aws ec2 create-security-group --group-name "$SG_NAME" --description "Campus Pulse web traffic" \
    --vpc-id "$VPC" --query GroupId --output text)
  for port in 80 443; do
    aws ec2 authorize-security-group-ingress --group-id "$SG" --protocol tcp --port "$port" --cidr 0.0.0.0/0 >/dev/null
  done
fi
if [[ -n "$ALLOW_SSH_FROM" ]]; then
  aws ec2 authorize-security-group-ingress --group-id "$SG" --protocol tcp --port 22 --cidr "$ALLOW_SSH_FROM" >/dev/null 2>&1 || true
fi

# ---- First-boot script: install everything via deploy/setup-ec2.sh -----------
USERDATA=$(mktemp)
cat > "$USERDATA" <<EOF
#!/bin/bash
set -euxo pipefail
exec > >(tee -a /var/log/campus-pulse-setup.log) 2>&1
export HOME=/root DEBIAN_FRONTEND=noninteractive
git clone "$REPO_URL" /tmp/cp-setup
REPO_URL="$REPO_URL" AWS_REGION="$REGION" SQS_QUEUE_URL="$SQS_QUEUE_URL" bash /tmp/cp-setup/deploy/setup-ec2.sh
EOF

# ---- Launch ------------------------------------------------------------------
log "Launching $INSTANCE_TYPE instance"
IID=$(aws ec2 run-instances \
  --image-id "$AMI" --instance-type "$INSTANCE_TYPE" --key-name "$KEY_NAME" \
  --security-group-ids "$SG" --user-data "file://$USERDATA" \
  --block-device-mappings '[{"DeviceName":"/dev/sda1","Ebs":{"VolumeSize":16,"VolumeType":"gp3","DeleteOnTermination":true}}]' \
  --metadata-options HttpTokens=required \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=$NAME}]" \
  --query 'Instances[0].InstanceId' --output text)
rm -f "$USERDATA"
echo "Instance: $IID"
aws ec2 wait instance-running --instance-ids "$IID"

# ---- Public IP ---------------------------------------------------------------
if [[ -z "$NO_EIP" ]]; then
  log "Allocating an Elastic IP (stable address)"
  ALLOC=$(aws ec2 allocate-address --domain vpc \
    --tag-specifications "ResourceType=elastic-ip,Tags=[{Key=Name,Value=$NAME}]" \
    --query AllocationId --output text)
  aws ec2 associate-address --instance-id "$IID" --allocation-id "$ALLOC" >/dev/null
  IP=$(aws ec2 describe-addresses --allocation-ids "$ALLOC" --query 'Addresses[0].PublicIp' --output text)
else
  IP=$(aws ec2 describe-instances --instance-ids "$IID" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
fi
[[ -n "$IP" && "$IP" != "None" ]] || die "Instance has no public IP (is auto-assign public IP off in the default subnet?)"

# ---- Wait for the app ---------------------------------------------------------
log "Installing on the server (Node, MySQL, nginx, app). Usually 4-8 minutes..."
for _ in $(seq 1 90); do
  if curl -fsS -m 5 "http://$IP/api/meta" >/dev/null 2>&1; then
    log "Campus Pulse is live ✔"
    echo "  URL:      http://$IP"
    echo "  Admin:    admin@campuspulse.test / Admin123!"
    echo "  Student:  sara@campuspulse.test / Student123!"
    echo "  Logs:     EC2 console -> $IID -> Actions -> Monitor and troubleshoot -> Get system log"
    exit 0
  fi
  printf '.'
  sleep 10
done
echo
die "Not answering after 15 minutes. Check the instance's system log in the EC2 console ($IID)."
