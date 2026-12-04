#!/usr/bin/env bash
# Remove everything deploy/aws-launch.sh created (run in AWS CloudShell after grading):
#   bash campus-pulse/deploy/aws-teardown.sh
# Deletes the instance (and its disk and database), the Elastic IP, the security group and the key pair.
set -euo pipefail
REGION=${REGION:-${AWS_REGION:-eu-central-1}}
NAME=campus-pulse
KEY_NAME=campus-pulse-key
SG_NAME=campus-pulse-web
export AWS_PAGER=""
aws() { command aws --region "$REGION" "$@"; }

read -r -p "This permanently deletes the Campus Pulse server and its database in $REGION. Type 'delete' to continue: " ok
[[ "$ok" == "delete" ]] || { echo "Cancelled."; exit 1; }

for ALLOC in $(aws ec2 describe-addresses --filters "Name=tag:Name,Values=$NAME" --query 'Addresses[].AllocationId' --output text); do
  ASSOC=$(aws ec2 describe-addresses --allocation-ids "$ALLOC" --query 'Addresses[0].AssociationId' --output text)
  [[ "$ASSOC" != "None" ]] && aws ec2 disassociate-address --association-id "$ASSOC"
  aws ec2 release-address --allocation-id "$ALLOC" && echo "Released Elastic IP $ALLOC"
done

IIDS=$(aws ec2 describe-instances --filters "Name=tag:Name,Values=$NAME" "Name=instance-state-name,Values=pending,running,stopping,stopped" \
  --query 'Reservations[].Instances[].InstanceId' --output text)
if [[ -n "$IIDS" ]]; then
  # shellcheck disable=SC2086
  aws ec2 terminate-instances --instance-ids $IIDS >/dev/null && echo "Terminating $IIDS"
  # shellcheck disable=SC2086
  aws ec2 wait instance-terminated --instance-ids $IIDS
fi

SG=$(aws ec2 describe-security-groups --filters "Name=group-name,Values=$SG_NAME" --query 'SecurityGroups[0].GroupId' --output text)
[[ "$SG" != "None" ]] && aws ec2 delete-security-group --group-id "$SG" && echo "Deleted security group $SG"
aws ec2 delete-key-pair --key-name "$KEY_NAME" >/dev/null 2>&1 && echo "Deleted key pair $KEY_NAME" || true
echo "Done."
