#!/usr/bin/env bash
# Turn on emailed sign-up codes: SES (sender + test recipients) -> SQS queue + DLQ -> Lambda worker,
# give the EC2 instance permission to queue messages, and point the running app at the queue.
# Run in AWS CloudShell, in the folder where you cloned the repo:
#
#   FROM_EMAIL="you@gmail.com" RECIPIENTS="abc12@mail.aub.edu def34@mail.aub.edu" \
#     bash campus-pulse/deploy/aws-email.sh
#
# FROM_EMAIL   address the codes are sent from (you click a verification link AWS sends to it)
# RECIPIENTS   addresses allowed to receive codes while SES is in sandbox mode (each gets a link too)
# REQUEST_PRODUCTION=1  also ask AWS to lift the sandbox (reviewed by AWS, usually within a day)
# Safe to re-run: existing resources are reused.
set -euo pipefail

REGION=${REGION:-${AWS_REGION:-eu-central-1}}
FROM_EMAIL=${FROM_EMAIL:?Set FROM_EMAIL, e.g. FROM_EMAIL=you@gmail.com}
RECIPIENTS=${RECIPIENTS:-}
NAME=campus-pulse
QUEUE=campus-pulse-email
DLQ=campus-pulse-email-dlq
FUNC=campus-pulse-email-worker
LAMBDA_ROLE=campus-pulse-email-worker-role
EC2_ROLE=campus-pulse-ec2
KEY="$HOME/campus-pulse-key.pem"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export AWS_PAGER=""

aws() { command aws --region "$REGION" "$@"; }
log() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mError: %s\033[0m\n' "$*" >&2; exit 1; }
retry() { local n=0; until "$@"; do n=$((n+1)); [[ $n -ge 8 ]] && return 1; sleep 10; done; }

ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
IID=$(aws ec2 describe-instances --filters "Name=tag:Name,Values=$NAME" "Name=instance-state-name,Values=running" \
  --query 'Reservations[0].Instances[0].InstanceId' --output text)
[[ "$IID" != "None" ]] || die "No running '$NAME' instance. Run deploy/aws-launch.sh first."
log "Account $ACCOUNT, region $REGION, instance $IID"

# ---- 1. SES identities -------------------------------------------------------
log "SES: verifying $FROM_EMAIL ${RECIPIENTS:+and $RECIPIENTS}"
for addr in $FROM_EMAIL $RECIPIENTS; do
  if ! aws sesv2 get-email-identity --email-identity "$addr" >/dev/null 2>&1; then
    aws sesv2 create-email-identity --email-identity "$addr" >/dev/null
    echo "  verification email sent to $addr"
  fi
done
echo "  Open each inbox (check Junk) and click the Amazon SES verification link."
for _ in $(seq 1 60); do
  pending=""
  for addr in $FROM_EMAIL $RECIPIENTS; do
    ok=$(aws sesv2 get-email-identity --email-identity "$addr" --query VerifiedForSendingStatus --output text)
    [[ "$ok" == "True" ]] || pending="$pending $addr"
  done
  [[ -z "$pending" ]] && break
  printf '\r  waiting for:%s   ' "$pending"
  sleep 15
done
echo
[[ -z "${pending:-}" ]] || die "Still unverified after 15 min:$pending. Click the links, then re-run this script."
echo "  all addresses verified ✔"
if [[ "$(aws sesv2 get-account --query ProductionAccessEnabled --output text)" != "True" ]]; then
  echo "  SES is in sandbox mode: codes can only go to the verified addresses above."
  if [[ -n "${REQUEST_PRODUCTION:-}" ]]; then
    aws sesv2 put-account-details --production-access-enabled --mail-type TRANSACTIONAL \
      --website-url "http://$(aws ec2 describe-instances --instance-ids "$IID" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)" \
      --use-case-description "One-time 6-digit sign-up verification codes for a university course project (Campus Pulse, AUB CMPS 278). Only users who register receive one email each; about 10 emails per day; no marketing." \
      --contact-language EN >/dev/null \
      && echo "  production access requested (AWS reviews it, usually within a day)" \
      || echo "  could not request it from here: use SES console -> Account dashboard -> Request production access"
  fi
fi

# ---- 2. SQS queue + dead-letter queue ----------------------------------------
log "SQS: $QUEUE (+ $DLQ)"
qurl() { aws sqs get-queue-url --queue-name "$1" --query QueueUrl --output text 2>/dev/null || true; }
DLQ_URL=$(qurl "$DLQ"); [[ -n "$DLQ_URL" ]] || DLQ_URL=$(aws sqs create-queue --queue-name "$DLQ" --query QueueUrl --output text)
DLQ_ARN=$(aws sqs get-queue-attributes --queue-url "$DLQ_URL" --attribute-names QueueArn --query Attributes.QueueArn --output text)
ATTRS=$(mktemp)
cat > "$ATTRS" <<EOF
{"VisibilityTimeout":"60","RedrivePolicy":"{\"deadLetterTargetArn\":\"$DLQ_ARN\",\"maxReceiveCount\":\"3\"}"}
EOF
Q_URL=$(qurl "$QUEUE")
if [[ -z "$Q_URL" ]]; then
  Q_URL=$(aws sqs create-queue --queue-name "$QUEUE" --attributes "file://$ATTRS" --query QueueUrl --output text)
else
  aws sqs set-queue-attributes --queue-url "$Q_URL" --attributes "file://$ATTRS"
fi
rm -f "$ATTRS"
Q_ARN=$(aws sqs get-queue-attributes --queue-url "$Q_URL" --attribute-names QueueArn --query Attributes.QueueArn --output text)
echo "  $Q_URL"

# ---- 3. Lambda role ----------------------------------------------------------
log "IAM: role for the Lambda worker"
if ! aws iam get-role --role-name "$LAMBDA_ROLE" >/dev/null 2>&1; then
  aws iam create-role --role-name "$LAMBDA_ROLE" --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
fi
aws iam attach-role-policy --role-name "$LAMBDA_ROLE" --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaSQSQueueExecutionRole
aws iam put-role-policy --role-name "$LAMBDA_ROLE" --policy-name ses-send --policy-document \
  "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"ses:SendEmail\",\"ses:SendRawEmail\"],\"Resource\":\"arn:aws:ses:$REGION:$ACCOUNT:identity/*\"}]}"
LAMBDA_ROLE_ARN=$(aws iam get-role --role-name "$LAMBDA_ROLE" --query Role.Arn --output text)

# ---- 4. Lambda function ------------------------------------------------------
log "Lambda: $FUNC"
ZIP=$(mktemp -d)/worker.zip
python3 - "$HERE/lambda/email-worker/index.mjs" "$ZIP" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED) as z:
    z.write(sys.argv[1], 'index.mjs')
PY
ENVJSON=$(python3 -c 'import json,sys; print(json.dumps({"Variables":{"FROM_EMAIL":"Campus Pulse <"+sys.argv[1]+">"}}))' "$FROM_EMAIL")
if aws lambda get-function --function-name "$FUNC" >/dev/null 2>&1; then
  aws lambda update-function-code --function-name "$FUNC" --zip-file "fileb://$ZIP" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$FUNC"
  aws lambda update-function-configuration --function-name "$FUNC" --environment "$ENVJSON" --timeout 10 >/dev/null
else
  # a brand-new role takes a few seconds before Lambda can use it
  retry aws lambda create-function --function-name "$FUNC" --runtime nodejs22.x --handler index.handler \
    --role "$LAMBDA_ROLE_ARN" --zip-file "fileb://$ZIP" --timeout 10 --environment "$ENVJSON" >/dev/null \
    || die "Could not create the Lambda function."
fi
aws lambda wait function-active-v2 --function-name "$FUNC"
aws lambda wait function-updated-v2 --function-name "$FUNC"
MAPPING=$(aws lambda list-event-source-mappings --function-name "$FUNC" --event-source-arn "$Q_ARN" \
  --query 'EventSourceMappings[0].UUID' --output text)
if [[ "$MAPPING" == "None" ]]; then
  retry aws lambda create-event-source-mapping --function-name "$FUNC" --event-source-arn "$Q_ARN" \
    --batch-size 10 --function-response-types ReportBatchItemFailures >/dev/null \
    || die "Could not connect the queue to the Lambda."
fi
echo "  queue -> Lambda trigger ready"

# ---- 5. Let the EC2 instance send to the queue -------------------------------
log "IAM: instance role $EC2_ROLE (sqs:SendMessage on $QUEUE only)"
if ! aws iam get-role --role-name "$EC2_ROLE" >/dev/null 2>&1; then
  aws iam create-role --role-name "$EC2_ROLE" --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
fi
aws iam put-role-policy --role-name "$EC2_ROLE" --policy-name send-email-jobs --policy-document \
  "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"sqs:SendMessage\",\"Resource\":\"$Q_ARN\"}]}"
if ! aws iam get-instance-profile --instance-profile-name "$EC2_ROLE" >/dev/null 2>&1; then
  aws iam create-instance-profile --instance-profile-name "$EC2_ROLE" >/dev/null
  aws iam add-role-to-instance-profile --instance-profile-name "$EC2_ROLE" --role-name "$EC2_ROLE"
fi
ASSOC=$(aws ec2 describe-iam-instance-profile-associations --filters "Name=instance-id,Values=$IID" "Name=state,Values=associated,associating" \
  --query 'IamInstanceProfileAssociations[0].AssociationId' --output text)
if [[ "$ASSOC" == "None" ]]; then
  retry aws ec2 associate-iam-instance-profile --instance-id "$IID" --iam-instance-profile "Name=$EC2_ROLE" >/dev/null \
    || die "Could not attach the role to the instance."
fi
echo "  role attached to $IID"

# ---- 6. Point the app at the queue -------------------------------------------
log "Configuring the app on the server"
IP=$(aws ec2 describe-instances --instance-ids "$IID" --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
[[ -f "$KEY" ]] || die "SSH key $KEY not found (it is created by aws-launch.sh in this CloudShell)."
MYIP=$(curl -s https://checkip.amazonaws.com)
aws ec2 authorize-security-group-ingress --group-name campus-pulse-web --protocol tcp --port 22 --cidr "$MYIP/32" >/dev/null 2>&1 || true
ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=20 "ubuntu@$IP" \
  "sudo sed -i 's|^SQS_QUEUE_URL=.*|SQS_QUEUE_URL=$Q_URL|; s|^AWS_REGION=.*|AWS_REGION=$REGION|' /opt/campus-pulse/.env \
   && sudo grep -q '^SQS_QUEUE_URL=$Q_URL' /opt/campus-pulse/.env && sudo systemctl restart campus-pulse && sleep 2 \
   && curl -fsS http://127.0.0.1:3000/api/meta >/dev/null && echo '  app restarted with SQS_QUEUE_URL set'"

# ---- 7. End-to-end test ------------------------------------------------------
TEST_TO=${RECIPIENTS%% *}; TEST_TO=${TEST_TO:-$FROM_EMAIL}
log "Test: queueing a sample email to $TEST_TO"
aws sqs send-message --queue-url "$Q_URL" \
  --message-body "{\"type\":\"verify-email\",\"to\":\"$TEST_TO\",\"name\":\"Test\",\"code\":\"123456\"}" >/dev/null
echo "  Check $TEST_TO (and Junk) for 'Your Campus Pulse verification code' with code 123456."
log "Done ✔  Sign up on http://$IP with a verified address: the code now arrives by email."
echo "  Lambda logs: CloudWatch -> Log groups -> /aws/lambda/$FUNC"
