# Deploying Campus Pulse on AWS

## Fastest: one command (no clicking, no SSH)

1. Sign in to the AWS console and set the region (top right) to **Europe (Frankfurt) eu-central-1**.
2. Open **CloudShell** (the `>_` icon in the top bar).
3. Run:
   ```bash
   git clone https://github.com/ahmadj3000/campus-pulse.git && bash campus-pulse/deploy/aws-launch.sh
   ```
4. Wait 5–10 minutes. It prints the live URL (`http://<elastic-ip>`).

This launches a t3.micro Ubuntu instance that installs Node, MySQL, nginx and the app on first boot (`deploy/setup-ec2.sh`), opens ports 80/443 and attaches an Elastic IP. Verification codes are written to the app log until email is set up (sections 1–3 below). Then rerun with `SQS_QUEUE_URL=...` after `bash campus-pulse/deploy/aws-teardown.sh`, or follow section 4.

### Turn on emailed codes (SES → SQS → Lambda), one command

In CloudShell (same folder):
```bash
FROM_EMAIL="you@gmail.com" RECIPIENTS="abc12@mail.aub.edu def34@mail.aub.edu" bash campus-pulse/deploy/aws-email.sh
```
AWS emails a verification link to each address: click them (check Junk). The script waits, then creates the queue + dead-letter queue, the Lambda worker and its trigger, gives the EC2 instance permission to queue messages, points the app at the queue and sends a test email. While SES is in sandbox mode only the verified addresses receive codes. Add `REQUEST_PRODUCTION=1` to also ask AWS to lift that.

### Turn on HTTPS, one command

1. Get a free subdomain at **duckdns.org** (e.g. `campuspulse-aub`) and set its IP to your Elastic IP.
2. In CloudShell:
   ```bash
   ssh -i ~/campus-pulse-key.pem ubuntu@<ELASTIC_IP> 'bash /opt/campus-pulse/deploy/update.sh && sudo DOMAIN=campuspulse-aub.duckdns.org CERT_EMAIL=you@gmail.com bash /opt/campus-pulse/deploy/enable-https.sh'
   ```
It gets a Let's Encrypt certificate, redirects http → https and switches the app to HTTPS-only cookies.

To delete everything after grading: `bash campus-pulse/deploy/aws-teardown.sh`.

---

## Full manual setup (with emailed verification codes)

```
                    ┌──────────── EC2 (Ubuntu 24.04, t3.micro) ────────────┐
 Browser ──HTTPS──▶ │ nginx :80/:443 ──▶ Node/Express :3000 ──▶ MySQL 8    │
                    └──────────────────────────┬───────────────────────────┘
                                               │ SendMessage (instance role, no keys)
                                               ▼
                                     SQS  campus-pulse-email ──(3 failures)──▶ campus-pulse-email-dlq
                                               │ trigger
                                               ▼
                                     Lambda  campus-pulse-email-worker ──SendEmail──▶ SES ──▶ student inbox
```

Sign-up sends a 6-digit code to the student's `@mail.aub.edu` address. The API never waits on email delivery. It drops a message on SQS and returns. A Lambda worker sends the email through SES, retries failures, and parks repeated failures in a dead-letter queue.

Use **one region for everything**. This guide uses **eu-central-1 (Frankfurt)**, which is close to Beirut.

Expect about 45–60 minutes the first time. **Do step 1 first**, because SES production access can take up to a day to be approved.

---

## 1. SES: sender identity and production access

1. Open **SES → Identities → Create identity**.
   - **Email address** (easiest): use your own address, e.g. your Gmail. Click the verification link SES emails you.
   - **Domain** (better deliverability, if you own one): add the DKIM CNAME records it shows you.
2. **Sandbox mode:** new SES accounts can only send *to* verified addresses. Until production access is approved, also create an *Email address* identity for each recipient you'll demo with (your team's `@mail.aub.edu` addresses) and click the links.
3. **Request production access:** SES → **Account dashboard → Request production access**.
   - Mail type: *Transactional*.
   - Use case: "One-time sign-up verification codes for a university course project; only users who register receive email; ~10 emails/day."

Codes sent from a Gmail address through SES may land in Outlook's **Junk** folder. The verify page tells users to check Junk.

## 2. SQS: queue + dead-letter queue

1. **SQS → Create queue**, type *Standard*, name `campus-pulse-email-dlq`. Keep the defaults.
2. **Create queue**, type *Standard*, name `campus-pulse-email`:
   - Visibility timeout: **60 seconds**
   - Dead-letter queue: enable it, choose `campus-pulse-email-dlq`, **Maximum receives = 3**
3. Copy the queue **URL** and **ARN** of `campus-pulse-email`.

## 3. Lambda: email worker

1. **Lambda → Create function**: *Author from scratch*, name `campus-pulse-email-worker`, runtime **Node.js 22.x**, architecture arm64 or x86_64.
2. Under **Code**, delete the sample, create a file named **`index.mjs`**, paste in [`lambda/email-worker/index.mjs`](../lambda/email-worker/index.mjs), then click **Deploy**. Handler stays `index.handler`.
3. **Configuration → Environment variables:** `FROM_EMAIL` = your verified sender, e.g. `Campus Pulse <you@gmail.com>`
4. **Configuration → General:** Timeout = **10 s**
5. **Configuration → Permissions:** click the execution role, then:
   - **Add permissions → Attach policies →** `AWSLambdaSQSQueueExecutionRole`
   - **Add permissions → Create inline policy → JSON →** paste [`deploy/iam/lambda-ses-policy.json`](iam/lambda-ses-policy.json) (replace the region and account id)
6. **Add trigger → SQS →** `campus-pulse-email`, batch size 10, and turn on **Report batch item failures**.

**Test it:** in SQS, open `campus-pulse-email` and use **Send and receive messages** with this body. The email should arrive within seconds; if not, check **Lambda → Monitor → CloudWatch logs**.
```json
{"type":"verify-email","to":"<a verified address>","name":"Test","code":"123456"}
```

## 4. EC2: the app server

1. **IAM → Roles → Create role:**
   - Trusted entity: *AWS service → EC2*. Skip the managed policies.
   - Name `campus-pulse-ec2`.
   - Then add an **inline policy** from [`deploy/iam/ec2-sqs-policy.json`](iam/ec2-sqs-policy.json), with your queue ARN.
2. **EC2 → Launch instance:**
   - Name `campus-pulse`. AMI **Ubuntu Server 24.04 LTS**, type **t3.micro** (free-tier eligible). Create or download a key pair (`.pem`).
   - Security group: allow **SSH 22 from My IP**, plus **HTTP 80** and **HTTPS 443** from anywhere.
   - Storage: 16 GB gp3.
   - **Advanced details → IAM instance profile →** `campus-pulse-ec2`
3. **EC2 → Elastic IPs → Allocate → Associate** with the instance. This keeps the IP from changing if the instance is stopped.

## 5. (Optional but recommended) Free HTTPS hostname

Without HTTPS, passwords travel in plain text, and the app needs `COOKIE_SECURE=false`.

1. Sign in at **duckdns.org** and create a subdomain, e.g. `campuspulse-aub`.
2. Set its IP to your **Elastic IP**.
3. Pass `DOMAIN=campuspulse-aub.duckdns.org CERT_EMAIL=you@gmail.com` to the setup script below. It gets a Let's Encrypt certificate and turns on HTTPS-only cookies automatically.

## 6. Install the app

From PowerShell on your PC:
```powershell
ssh -i C:\path\to\key.pem ubuntu@<ELASTIC_IP>
```
If SSH complains the key is "too open", fix its permissions once:
```powershell
icacls C:\path\to\key.pem /inheritance:r /grant:r "$($env:USERNAME):(R)"
```

Then, on the instance:
```bash
git clone https://github.com/<you>/campus-pulse.git /tmp/cp
REPO_URL=https://github.com/<you>/campus-pulse.git \
DOMAIN=campuspulse-aub.duckdns.org CERT_EMAIL=you@gmail.com \
AWS_REGION=eu-central-1 \
SQS_QUEUE_URL=https://sqs.eu-central-1.amazonaws.com/<account-id>/campus-pulse-email \
bash /tmp/cp/deploy/setup-ec2.sh
```
- Leave out `DOMAIN`/`CERT_EMAIL` to use plain `http://<ELASTIC_IP>`.
- Leave out `SQS_QUEUE_URL` and verification codes are written to the log instead (`sudo journalctl -u campus-pulse | grep email:dev`).

**Private repo?** Either make it public for grading, or copy the code up instead of cloning it. From PowerShell:
```powershell
scp -i key.pem campus-pulse.zip ubuntu@<ELASTIC_IP>:~
```
Then on the instance:
```bash
sudo apt-get install -y unzip && unzip campus-pulse.zip && sudo mv campus-pulse /opt/
bash /opt/campus-pulse/deploy/setup-ec2.sh   # (no REPO_URL)
```

## 7. Day-to-day

| Task | Command (on the instance) |
|---|---|
| Deploy new code | `bash /opt/campus-pulse/deploy/update.sh` |
| Reset demo data (before recording) | `bash /opt/campus-pulse/deploy/update.sh --reseed` |
| App logs | `sudo journalctl -u campus-pulse -f` |
| Restart | `sudo systemctl restart campus-pulse` |
| Run acceptance tests against the live site | on your PC: `$env:BASE_URL="https://campuspulse-aub.duckdns.org"; npm run test:acceptance` |

Running the acceptance tests against the live site creates test data. Reseed afterwards.

## Cost

- **Free tier:** t3.micro, SQS (1M requests/month), Lambda (1M invocations/month), and SES (pennies at this volume).
- **Elastic IP:** about $3.60 a month.
- **When grading is over:** stop or terminate the instance and release the Elastic IP.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Login "works" but you stay signed out | You're on `http://` while `COOKIE_SECURE=true`. Use the HTTPS URL, or set `COOKIE_SECURE=false` in `/opt/campus-pulse/.env` and restart. |
| No email arrives | Check Lambda CloudWatch logs. `MessageRejected: Email address is not verified` means SES is still in sandbox, so verify the recipient. Also check Junk. |
| `AccessDenied ... sqs:SendMessage` in app logs | The instance has no `campus-pulse-ec2` role, or the queue ARN in the policy is wrong. |
| Messages piling up in the DLQ | The Lambda keeps failing. Read its logs, fix it, then use **Start DLQ redrive** in SQS. |
| certbot fails | The DuckDNS IP must equal the Elastic IP, and port 80 must be open in the security group. |
