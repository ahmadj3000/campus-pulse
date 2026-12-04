#!/usr/bin/env bash
# Pull the latest code and restart. Run on the EC2 instance: bash /opt/campus-pulse/deploy/update.sh
# Add --reseed to reset the database to the demo seed data (do this right before recording the demo).
set -euo pipefail
cd /opt/campus-pulse
sudo -u campus git pull --ff-only
sudo -u campus -H npm ci --omit=dev
if [[ "${1:-}" == "--reseed" ]]; then
  sudo -u campus -H npm run db:setup
fi
sudo systemctl restart campus-pulse
sleep 2 && curl -fsS http://127.0.0.1:3000/api/meta >/dev/null && echo "Updated and running ✔"
