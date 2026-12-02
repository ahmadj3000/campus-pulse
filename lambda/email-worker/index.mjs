// AWS Lambda: consumes the Campus Pulse SQS email queue and sends emails through Amazon SES.
// Runtime: Node.js 20.x or 22.x (the AWS SDK v3 is built in, so no dependencies to bundle).
// Environment variables:
//   FROM_EMAIL  a verified SES identity, e.g. "Campus Pulse <no-reply@yourdomain.com>"
// Trigger: the SQS queue, with "Report batch item failures" enabled so only failed
// messages are retried (and land in the dead-letter queue after max receives).
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

const ses = new SESv2Client({});

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function verificationEmail({ name, code }) {
  const safeName = escapeHtml(name || 'there');
  const safeCode = escapeHtml(code);
  return {
    subject: `${code} is your Campus Pulse verification code`,
    text: `Hi ${name || 'there'},\n\nYour Campus Pulse verification code is ${code}.\nIt expires in 10 minutes.\n\nIf you didn't sign up, you can ignore this email.`,
    html: `<!doctype html><html><body style="margin:0;background:#f1eadb;font-family:Arial,Helvetica,sans-serif;color:#1f1b2e">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
    <table role="presentation" width="100%" style="max-width:460px;background:#fbf7ee;border:2px solid #1f1b2e;box-shadow:4px 4px 0 #0078bf">
      <tr><td style="background:#0078bf;color:#fbf7ee;padding:14px 20px;font-weight:bold;font-size:18px">Campus <span style="color:#ff48b0">Pulse</span></td></tr>
      <tr><td style="padding:24px 20px">
        <p style="margin:0 0 12px">Hi ${safeName},</p>
        <p style="margin:0 0 16px">Use this code to finish creating your account:</p>
        <p style="margin:0 0 16px;font-family:'Courier New',monospace;font-size:34px;letter-spacing:8px;font-weight:bold;background:#ffd9ee;border:2px solid #1f1b2e;padding:12px;text-align:center">${safeCode}</p>
        <p style="margin:0;color:#7a7386;font-size:13px">It expires in 10 minutes. If you didn't sign up, ignore this email.</p>
      </td></tr>
    </table>
  </td></tr></table></body></html>`,
  };
}

export const handler = async (event) => {
  const batchItemFailures = [];
  for (const record of event.Records || []) {
    try {
      const msg = JSON.parse(record.body);
      if (msg.type !== 'verify-email' || !msg.to || !/^[0-9]{6}$/.test(String(msg.code))) {
        console.warn('Skipping malformed message', record.messageId);
        continue; // don't retry garbage
      }
      const mail = verificationEmail(msg);
      await ses.send(new SendEmailCommand({
        FromEmailAddress: process.env.FROM_EMAIL,
        Destination: { ToAddresses: [msg.to] },
        Content: {
          Simple: {
            Subject: { Data: mail.subject, Charset: 'UTF-8' },
            Body: { Text: { Data: mail.text, Charset: 'UTF-8' }, Html: { Data: mail.html, Charset: 'UTF-8' } },
          },
        },
      }));
      console.log('Sent verification email', { messageId: record.messageId, to: msg.to.replace(/^(.{2}).*(@.*)$/, '$1***$2') });
    } catch (err) {
      console.error('Failed to send', record.messageId, err);
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures };
};
