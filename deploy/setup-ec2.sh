#!/usr/bin/env bash
# One-shot setup for Campus Pulse on a fresh Ubuntu 24.04 EC2 instance.
# Installs Node 22, MySQL 8, nginx; creates the database; runs the app as a systemd service
# behind nginx; optionally gets a free HTTPS certificate.
#
# Usage (on the instance):
#   REPO_URL=https://github.com/you/campus-pulse.git \
#   DOMAIN=campuspulse.duckdns.org CERT_EMAIL=you@example.com \
#   AWS_REGION=eu-central-1 SQS_QUEUE_URL=https://sqs.eu-central-1.amazonaws.com/123456789012/campus-pulse-email \
#   bash setup-ec2.sh
#
# DOMAIN/CERT_EMAIL are optional (without them the site runs on plain HTTP at the instance's IP).
# SQS_QUEUE_URL is optional (without it verification codes are written to the app log).
set -euo pipefail

APP_DIR=/opt/campus-pulse
APP_USER=campus
DB_NAME=campus_pulse
DB_USER=campus
REPO_URL=${REPO_URL:-}
DOMAIN=${DOMAIN:-}
CERT_EMAIL=${CERT_EMAIL:-}
AWS_REGION=${AWS_REGION:-eu-central-1}
SQS_QUEUE_URL=${SQS_QUEUE_URL:-}

log() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }

log "Adding 1 GB swap (helps small instances during npm install)"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

log "Installing packages (Node 22, MySQL, nginx)"
# wait (up to 10 min) for Ubuntu's first-boot automatic updates to release the package lock
APT="-o DPkg::Lock::Timeout=600"
sudo apt-get $APT update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get $APT install -y ca-certificates curl git nginx mysql-server openssl
if ! command -v node >/dev/null || [[ "$(node -v)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get $APT install -y nodejs
fi
sudo systemctl enable --now mysql nginx

log "Creating app user and fetching code"
id -u "$APP_USER" >/dev/null 2>&1 || sudo useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
if [[ -n "$REPO_URL" && ! -d "$APP_DIR/.git" ]]; then
  sudo git clone "$REPO_URL" "$APP_DIR"
elif [[ ! -f "$APP_DIR/package.json" ]]; then
  echo "No code in $APP_DIR. Set REPO_URL, or copy the project there first (see deploy/AWS.md)." >&2
  exit 1
fi
sudo chown -R "$APP_USER:$APP_USER" "$APP_DIR"

log "Installing npm dependencies"
sudo -u "$APP_USER" -H bash -c "cd $APP_DIR && npm ci --omit=dev"

ENV_FILE="$APP_DIR/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  log "Creating database and .env"
  DB_PASS=$(openssl rand -hex 16)
  sudo mysql <<SQL
CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` CHARACTER SET utf8mb4;
CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';
CREATE USER IF NOT EXISTS '$DB_USER'@'127.0.0.1' IDENTIFIED BY '$DB_PASS';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost';
GRANT ALL PRIVILEGES ON \`$DB_NAME\`.* TO '$DB_USER'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
  COOKIE_SECURE=false; [[ -n "$DOMAIN" && -n "$CERT_EMAIL" ]] && COOKIE_SECURE=true
  sudo -u "$APP_USER" tee "$ENV_FILE" >/dev/null <<ENV
NODE_ENV=production
PORT=3000
SESSION_SECRET=$(openssl rand -hex 32)
COOKIE_SECURE=$COOKIE_SECURE
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=$DB_USER
DB_PASSWORD=$DB_PASS
DB_NAME=$DB_NAME
AWS_REGION=$AWS_REGION
SQS_QUEUE_URL=$SQS_QUEUE_URL
ENV
  sudo chmod 600 "$ENV_FILE"

  log "Applying schema + seed data"
  sudo -u "$APP_USER" -H bash -c "cd $APP_DIR && npm run db:setup"
else
  log ".env already exists, keeping it (database untouched)"
fi

log "Installing systemd service"
sudo tee /etc/systemd/system/campus-pulse.service >/dev/null <<UNIT
[Unit]
Description=Campus Pulse (Node/Express)
After=network.target mysql.service
Requires=mysql.service

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production
NoNewPrivileges=true
ProtectSystem=full
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now campus-pulse
sudo systemctl restart campus-pulse

log "Configuring nginx reverse proxy"
SERVER_NAME=${DOMAIN:-_}
sudo tee /etc/nginx/sites-available/campus-pulse >/dev/null <<NGINX
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name $SERVER_NAME;
    client_max_body_size 64k;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX
sudo ln -sf /etc/nginx/sites-available/campus-pulse /etc/nginx/sites-enabled/campus-pulse
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

if [[ -n "$DOMAIN" && -n "$CERT_EMAIL" ]]; then
  log "Getting a Let's Encrypt certificate for $DOMAIN"
  sudo apt-get $APT install -y certbot python3-certbot-nginx
  sudo certbot --nginx -d "$DOMAIN" -m "$CERT_EMAIL" --agree-tos --non-interactive --redirect
fi

sleep 2
if curl -fsS http://127.0.0.1:3000/api/meta >/dev/null; then
  log "Campus Pulse is running ✔"
  if [[ -n "$DOMAIN" && -n "$CERT_EMAIL" ]]; then echo "Open: https://$DOMAIN"; else
    echo "Open: http://$(curl -fsS -m 3 https://checkip.amazonaws.com 2>/dev/null || echo '<instance-public-ip>')"; fi
else
  echo "The app did not respond. Check: sudo journalctl -u campus-pulse -n 50" >&2
  exit 1
fi
