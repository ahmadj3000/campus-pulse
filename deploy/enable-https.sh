#!/usr/bin/env bash
# Enable HTTPS on the Campus Pulse server with a free Let's Encrypt certificate.
# Needs a hostname pointing at the server's Elastic IP (e.g. a free DuckDNS subdomain).
# Run ON the server (from CloudShell via ssh):
#   ssh -i ~/campus-pulse-key.pem ubuntu@<IP> \
#     'sudo DOMAIN=campuspulse-aub.duckdns.org CERT_EMAIL=you@gmail.com bash /opt/campus-pulse/deploy/enable-https.sh'
set -euo pipefail
DOMAIN=${DOMAIN:?Set DOMAIN, e.g. campuspulse-aub.duckdns.org}
CERT_EMAIL=${CERT_EMAIL:?Set CERT_EMAIL, the address for certificate expiry notices}
ENV_FILE=/opt/campus-pulse/.env
SITE=/etc/nginx/sites-available/campus-pulse

log() { printf '\n\033[1;35m==> %s\033[0m\n' "$*"; }

MY_IP=$(curl -fsS -m 5 https://checkip.amazonaws.com || true)
DNS_IP=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)
if [[ -z "$DNS_IP" || "$DNS_IP" != "$MY_IP" ]]; then
  echo "Error: $DOMAIN resolves to '${DNS_IP:-nothing}', but this server is $MY_IP." >&2
  echo "Set the DuckDNS IP to $MY_IP, wait a minute, then run this again." >&2
  exit 1
fi

log "Installing certbot"
sudo apt-get -o DPkg::Lock::Timeout=600 install -y certbot python3-certbot-nginx >/dev/null

log "Setting nginx server_name to $DOMAIN"
sudo sed -i "s/^\(\s*server_name\) .*;/\1 $DOMAIN;/" "$SITE"
sudo nginx -t && sudo systemctl reload nginx

log "Requesting the certificate"
sudo certbot --nginx -d "$DOMAIN" -m "$CERT_EMAIL" --agree-tos --non-interactive --redirect

log "Switching the app to HTTPS-only cookies and headers"
if grep -q '^COOKIE_SECURE=' "$ENV_FILE"; then
  sudo sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=true/' "$ENV_FILE"
else
  echo 'COOKIE_SECURE=true' | sudo tee -a "$ENV_FILE" >/dev/null
fi
sudo systemctl restart campus-pulse
sleep 2
curl -fsS "https://$DOMAIN/api/meta" >/dev/null && log "HTTPS is live ✔  https://$DOMAIN (http now redirects)"
