// Outgoing email. In production the API never talks to SES directly:
// it drops a message on an SQS queue, and a Lambda worker (lambda/email-worker)
// consumes the queue and sends the email through Amazon SES.
//
//   Express API --SendMessage--> SQS queue --trigger--> Lambda --SendEmail--> SES --> inbox
//
// Without SQS_QUEUE_URL (local development) the code is printed to the server console instead.
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');

const QUEUE_URL = process.env.SQS_QUEUE_URL || '';
const transport = QUEUE_URL ? 'sqs' : 'console';

let sqs = null;
function client() {
  // credentials come from the EC2 instance role (no keys in .env)
  if (!sqs) sqs = new SQSClient({ region: process.env.AWS_REGION });
  return sqs;
}

async function sendVerificationCode({ to, name, code }) {
  const message = { type: 'verify-email', to, name, code, sentAt: new Date().toISOString() };
  if (transport === 'sqs') {
    await client().send(new SendMessageCommand({ QueueUrl: QUEUE_URL, MessageBody: JSON.stringify(message) }));
    return;
  }
  console.log(`\n[email:dev] Verification code for ${to}: ${code}\n`);
}

module.exports = { sendVerificationCode, transport };
