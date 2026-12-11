#!/bin/bash
# Off-server copy of the nightly database backup, to Cloudflare R2 (bucket yott4-db-backups, EU jurisdiction).
# Run from your Mac:  ssh yott4 "AGE_RECIPIENT='age1…' bash -s" < scripts/server/offsite-backup.sh
# Safe to run again.
#
# - Each copy is encrypted with age to a public key; the private key never touches the server, so neither the
#   server nor Cloudflare can read the backups. Keep the private key safe (it is the only way to restore).
# - The R2 key lives in /etc/yott4/r2.env (root only). It can reach this one bucket, from this server's addresses only.
# - The bucket deletes copies after 90 days and locks each one against deletion for 30 days.
# - Free tier: 10 GB storage, 1M class A and 10M class B operations a month. Each night uses one list, one HEAD and
#   one upload (about 60 class A and 30 class B a month), and the script refuses to upload if the bucket would pass
#   8 GB or a single copy is over 500 MB, so it cannot run up a bill.
set -euo pipefail

: "${AGE_RECIPIENT:?Set AGE_RECIPIENT to the age public key}"
ACCOUNT=04756883e623edff9d8a8817c030df51

dnf -y -q install age rclone >/dev/null

install -d -m 750 -o root -g yott4-api /etc/yott4
printf '%s\n' "$AGE_RECIPIENT" > /etc/yott4/backup-recipient.txt
chmod 644 /etc/yott4/backup-recipient.txt

cat > /usr/local/bin/yott4-db-offsite <<EOF
#!/bin/bash
# Encrypt the newest nightly backup and copy it to R2. Never deletes anything there.
set -euo pipefail
[ -f /etc/yott4/r2.env ] || { echo "no /etc/yott4/r2.env yet: skipping the off-server copy"; exit 0; }
set -a; . /etc/yott4/r2.env; set +a
export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ENV_AUTH=false
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="\$R2_ACCESS_KEY_ID" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="\$R2_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_ENDPOINT=https://${ACCOUNT}.eu.r2.cloudflarestorage.com RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
BUCKET=r2:yott4-db-backups
MAX_FILE=\$((500 * 1024 * 1024))
MAX_BUCKET=\$((8 * 1024 * 1024 * 1024))

src=\$(ls -1t /var/lib/yott4/backups/yott4-*.db.gz 2>/dev/null | head -1)
[ -n "\$src" ] || { echo "no local backup to copy" >&2; exit 1; }
size=\$(stat -c %s "\$src")
[ "\$size" -le "\$MAX_FILE" ] || { echo "backup is \$size bytes, over the 500 MB limit: not uploading" >&2; exit 1; }
used=\$(rclone size --json "\$BUCKET" | python3 -c 'import json,sys; print(json.load(sys.stdin)["bytes"])')
[ \$((used + size)) -le "\$MAX_BUCKET" ] || { echo "bucket holds \$used bytes: uploading would pass 8 GB, stopping" >&2; exit 1; }

tmp=\$(mktemp)
trap 'rm -f "\$tmp"' EXIT
age -R /etc/yott4/backup-recipient.txt -o "\$tmp" "\$src"
name="\$(basename "\$src" .db.gz)-\$(date -u +%H%M%S).db.gz.age"
rclone copyto --no-traverse --s3-no-check-bucket "\$tmp" "\$BUCKET/\$name"
echo "copied \$name (\$(stat -c %s "\$tmp") bytes) to R2; bucket held \$used bytes before"
EOF
chmod 755 /usr/local/bin/yott4-db-offsite

cat > /etc/systemd/system/yott4-db-offsite.service <<'EOF'
[Unit]
Description=Copy the newest Yotta database backup to Cloudflare R2 (encrypted)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/yott4-db-offsite
UMask=0077
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ReadOnlyPaths=/var/lib/yott4/backups /etc/yott4
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
RestrictSUIDSGID=yes
RestrictNamespaces=yes
RestrictRealtime=yes
LockPersonality=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
EOF

# Run straight after every successful nightly backup.
install -d /etc/systemd/system/yott4-db-backup.service.d
cat > /etc/systemd/system/yott4-db-backup.service.d/offsite.conf <<'EOF'
[Unit]
OnSuccess=yott4-db-offsite.service
EOF
systemctl daemon-reload
echo "Off-server backup installed. Add the R2 key to /etc/yott4/r2.env, then: systemctl start yott4-db-offsite"
