#!/bin/bash
# Server hardening after the December 2026 security review.
# Run once from your Mac:  ssh yott4 'bash -s' < scripts/server/harden-server.sh
# Safe to run again. It does not reboot: it tells you at the end if a reboot is needed for the new kernel.
#
#  1. Installs the pending security updates now (kernel, OpenSSL, glibc were waiting).
#  2. Installs security updates automatically every day from now on (dnf-automatic, security only).
#  3. fail2ban bans an address for an hour after 5 failed SSH logins (over 100 failed logins a day were seen).
#  4. SSH: no X11 or port forwarding, 3 tries per connection, 30 seconds to log in. Keys only, as before.
#  5. The database files are readable by the API service only (the API unit's UMask=0077 comes from setup.sh).
set -euo pipefail

echo "== 1. security updates"
dnf -y -q upgrade --security

echo "== 2. automatic security updates"
dnf -y -q install dnf-automatic
mkdir -p /etc/dnf/automatic.conf.d
cat > /etc/dnf/automatic.conf.d/yott4.conf <<'EOF'
[commands]
upgrade_type = security
apply_updates = yes
reboot = never

[emitters]
emit_via = stdio
EOF
# Older dnf-automatic reads only the main file, so set the same values there as well.
if [ -f /etc/dnf/automatic.conf ]; then
  sed -i -e 's/^upgrade_type *=.*/upgrade_type = security/' -e 's/^apply_updates *=.*/apply_updates = yes/' /etc/dnf/automatic.conf
fi
systemctl enable --now dnf-automatic.timer

echo "== 3. fail2ban for SSH"
rpm -q epel-release >/dev/null 2>&1 || dnf -y -q install epel-release
dnf -y -q install fail2ban
cat > /etc/fail2ban/jail.d/yott4-sshd.local <<'EOF'
[DEFAULT]
backend = systemd
banaction = iptables-multiport

[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h
EOF
# nftables is the native firewall here; use it when the action is available.
if [ -f /etc/fail2ban/action.d/nftables-multiport.conf ]; then
  sed -i 's/^banaction = .*/banaction = nftables-multiport/' /etc/fail2ban/jail.d/yott4-sshd.local
fi
# The EPEL fail2ban package pulls in firewalld and enables it for the next boot. Its default zone allows only
# ssh, so after a reboot it would block 80/443 and take the site down. fail2ban bans with nftables directly.
systemctl disable --now firewalld 2>/dev/null || true
systemctl enable --now fail2ban
systemctl restart fail2ban
[ "$(systemctl is-enabled firewalld 2>/dev/null || true)" != "enabled" ] || { echo "firewalld is still enabled: do not reboot" >&2; exit 1; }

echo "== 4. SSH settings"
cat > /etc/ssh/sshd_config.d/10-yott4-hardening.conf <<'EOF'
PermitRootLogin prohibit-password
PasswordAuthentication no
KbdInteractiveAuthentication no
GSSAPIAuthentication no
AuthenticationMethods publickey
PermitEmptyPasswords no
X11Forwarding no
AllowTcpForwarding no
AllowAgentForwarding no
MaxAuthTries 3
LoginGraceTime 30
ClientAliveInterval 300
ClientAliveCountMax 2
EOF
if sshd -t; then
  systemctl reload sshd
else
  echo "sshd rejected the new settings; removing them so SSH keeps working" >&2
  rm -f /etc/ssh/sshd_config.d/10-yott4-hardening.conf
  exit 1
fi

echo "== 5. database file permissions"
find /var/lib/yott4 -maxdepth 2 -name 'yott4*.db*' -exec chmod 600 {} + 2>/dev/null || true
find /var/lib/yott4/backups -type f -exec chmod 600 {} + 2>/dev/null || true

echo
echo "== check"
echo "fail2ban: $(systemctl is-active fail2ban)   auto updates: $(systemctl is-active dnf-automatic.timer)"
sshd -T | grep -Ei '^(x11forwarding|allowtcpforwarding|maxauthtries|passwordauthentication|permitrootlogin) '
ls -l /var/lib/yott4/yott4.db
echo "firewalld at boot: $(systemctl is-enabled firewalld 2>/dev/null || true)"
running=$(uname -r); newest=$(rpm -q --last kernel-core | head -1 | awk '{print $1}' | sed 's/^kernel-core-//')
if [ "$running" != "$newest" ]; then
  echo
  echo "A new kernel ($newest) is installed but $running is still running."
  echo "Reboot when convenient (the site is down for about a minute):  ssh yott4 'systemctl reboot'"
fi
