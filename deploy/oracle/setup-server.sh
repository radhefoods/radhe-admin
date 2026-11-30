#!/usr/bin/env bash
# Prepares the Oracle Cloud server for the panel. Run once, with sudo, from a
# copy of this folder on the server:
#
#   sudo bash setup-server.sh \
#     --host admin-oracle.example.com \
#     --deploy-key "ssh-ed25519 AAAA… radhe-admin-deploy"
#
#   --host          The host name the panel answers under on this server.
#   --deploy-key    The PUBLIC half of the key GitHub Actions deploys with
#                   (or --deploy-key-file <path>). Never the private half.
#   --install-node  Install Node.js 24 from NodeSource when the server has no
#                   Node.js. Without it the script stops and says what to do.
#
# What it does, and nothing else:
#   - installs Nginx, certbot, curl and tar from the distribution;
#   - creates the account `radhe` (no password, key only) and /opt/radhe-admin;
#   - installs /opt/radhe-admin/bin/release, the service radhe-admin, and a
#     sudo rule that lets `radhe` restart that one service;
#   - adds /etc/nginx/conf.d/radhe-admin.conf for the host (other sites of the
#     server are not touched) and reloads Nginx;
#   - opens the ports 80 and 443 in the firewall of the machine.
#
# What it does not do: it changes no DNS record, asks for no certificate
# (the host name must point at the server first), opens nothing in the Oracle
# Cloud console, and stores no secret. It is safe to run again.
#
# Supports Ubuntu and Oracle Linux (and other apt or dnf systems).
# docs/architecture/configuration-and-deployment.md has the steps around it.

set -euo pipefail

APP_DIR=/opt/radhe-admin
APP_USER=radhe
SERVICE=radhe-admin.service
PORT_LIVE=3002
PORT_TEST=3992
NODE_MAJOR=24

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST=""
DEPLOY_KEY=""
INSTALL_NODE=0

say() { printf '\n== %s\n' "$*"; }
note() { printf '   %s\n' "$*"; }
fail() {
  printf '\nsetup-server: %s\n' "$*" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --host)
      HOST="${2:-}"
      shift 2
      ;;
    --deploy-key)
      DEPLOY_KEY="${2:-}"
      shift 2
      ;;
    --deploy-key-file)
      [ -f "${2:-}" ] || fail "no file ${2:-}"
      DEPLOY_KEY="$(cat "$2")"
      shift 2
      ;;
    --install-node)
      INSTALL_NODE=1
      shift
      ;;
    -h | --help)
      # The comment at the top of this file is the help.
      awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *) fail "unknown option $1 (see --help)" ;;
  esac
done

[ "$(id -u)" -eq 0 ] || fail "run it with sudo."
[[ "$HOST" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] ||
  fail "--host must be a host name such as admin-oracle.example.com."
[[ "$DEPLOY_KEY" =~ ^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp[0-9]+)\ [A-Za-z0-9+/=]+ ]] ||
  fail "--deploy-key must be a PUBLIC key (it starts with ssh-ed25519, ssh-rsa or ecdsa-sha2-…)."
case "$DEPLOY_KEY" in
  *PRIVATE*) fail "that is a private key. Give the public half (.pub)." ;;
esac
for file in release.sh radhe-admin.service nginx-site.conf; do
  [ -f "$HERE/$file" ] || fail "$file is missing next to this script: copy the whole folder deploy/oracle."
done

if command -v apt-get >/dev/null 2>&1; then
  FAMILY=apt
elif command -v dnf >/dev/null 2>&1; then
  FAMILY=dnf
else
  fail "neither apt-get nor dnf was found: this script knows Ubuntu and Oracle Linux."
fi

# ---------------------------------------------------------------- packages
say "Packages (Nginx, certbot, curl, tar)"
if [ "$FAMILY" = apt ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y nginx curl tar ca-certificates
  apt-get install -y certbot python3-certbot-nginx ||
    note "certbot could not be installed: install it by hand before asking for the certificate."
else
  dnf install -y nginx curl tar ca-certificates
  if ! dnf install -y certbot python3-certbot-nginx; then
    # certbot comes from EPEL on Oracle Linux and its relatives.
    major="$(. /etc/os-release && printf '%s' "${VERSION_ID%%.*}")"
    dnf install -y "oracle-epel-release-el${major}" || dnf install -y epel-release || true
    dnf install -y certbot python3-certbot-nginx ||
      note "certbot could not be installed: install it by hand before asking for the certificate."
  fi
fi

# ------------------------------------------------------------------ Node.js
say "Node.js $NODE_MAJOR"
if command -v node >/dev/null 2>&1; then
  found="$(node -v)"
  case "$found" in
    "v${NODE_MAJOR}."*) note "Found $found." ;;
    *)
      fail "this server has Node.js $found, the panel is built for $NODE_MAJOR. Another program may depend on $found, so nothing was changed. Install Node.js $NODE_MAJOR next to it (for example with a version manager) and make /usr/bin/node point at it, or run the panel on a server of its own."
      ;;
  esac
elif [ "$INSTALL_NODE" -eq 1 ]; then
  # NodeSource's own setup script, as nodejs.org points to for apt and dnf.
  if [ "$FAMILY" = apt ]; then
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
    apt-get install -y nodejs
  else
    curl -fsSL "https://rpm.nodesource.com/setup_${NODE_MAJOR}.x" | bash -
    dnf install -y nodejs
  fi
  note "Installed $(node -v)."
else
  fail "no Node.js on this server. Install Node.js $NODE_MAJOR yourself, or run this script again with --install-node (it then runs NodeSource's setup script as root)."
fi
[ -x /usr/bin/node ] || fail "the service starts /usr/bin/node, which does not exist here: link it to $(command -v node)."

# ------------------------------------------------------- the ports are free
for port in "$PORT_LIVE" "$PORT_TEST"; do
  if ss -ltnH "sport = :$port" 2>/dev/null | grep -q .; then
    if ! systemctl is-active --quiet "$SERVICE"; then
      fail "port $port is in use by another program. The panel needs $PORT_LIVE (live) and $PORT_TEST (test before a switch)."
    fi
  fi
done

# ------------------------------------------------------ account and folders
say "The account '$APP_USER' and $APP_DIR"
# An ordinary account with its home under /home: there SELinux (Oracle Linux)
# lets sshd read the key without any extra rule. It has no password; the
# only way in is the deploy key below.
if ! id "$APP_USER" >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash "$APP_USER"
fi
USER_HOME="$(getent passwd "$APP_USER" | cut -d: -f6)"
[ -d "$USER_HOME" ] || fail "the home folder of $APP_USER ($USER_HOME) does not exist."
install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$APP_DIR"
install -d -o "$APP_USER" -g "$APP_USER" -m 750 "$APP_DIR/releases" "$APP_DIR/incoming"
install -d -o root -g root -m 755 "$APP_DIR/bin"
install -o root -g root -m 755 "$HERE/release.sh" "$APP_DIR/bin/release"

# The key of the deployment: it may run commands and copy files, nothing else
# (no terminal, no forwarding).
install -d -o "$APP_USER" -g "$APP_USER" -m 700 "$USER_HOME/.ssh"
AUTH="$USER_HOME/.ssh/authorized_keys"
touch "$AUTH"
key_body="$(printf '%s' "$DEPLOY_KEY" | awk '{print $2}')"
if ! grep -qF "$key_body" "$AUTH"; then
  printf 'restrict %s\n' "$DEPLOY_KEY" >>"$AUTH"
  note "The deploy key was added."
else
  note "The deploy key was there already."
fi
chown "$APP_USER:$APP_USER" "$AUTH"
chmod 600 "$AUTH"
command -v restorecon >/dev/null 2>&1 && restorecon -R "$USER_HOME/.ssh" || true

# -------------------------------------------------------- service and sudo
say "The service $SERVICE"
install -o root -g root -m 644 "$HERE/radhe-admin.service" "/etc/systemd/system/$SERVICE"
SUDOERS=/etc/sudoers.d/radhe-admin
cat >"$SUDOERS.new" <<EOF
# The account that deploys the panel may restart its service, nothing else.
Defaults:$APP_USER !requiretty
$APP_USER ALL=(root) NOPASSWD: /usr/bin/systemctl restart $SERVICE
EOF
chmod 440 "$SUDOERS.new"
visudo -cf "$SUDOERS.new" >/dev/null || {
  rm -f "$SUDOERS.new"
  fail "the sudo rule did not pass visudo; nothing was installed."
}
mv -f "$SUDOERS.new" "$SUDOERS"
systemctl daemon-reload
# Started by the first deployment: there is no release to run yet.
systemctl enable "$SERVICE" >/dev/null 2>&1 || true

# ---------------------------------------------------------------- Nginx
say "Nginx for $HOST"
SITE=/etc/nginx/conf.d/radhe-admin.conf
if [ -f "$SITE" ] && grep -q "managed by Certbot" "$SITE"; then
  note "$SITE holds a certificate set up by certbot: left as it is."
else
  sed "s/__ADMIN_HOST__/$HOST/g" "$HERE/nginx-site.conf" >"$SITE"
fi
# SELinux (Oracle Linux): let Nginx reach the panel on the loopback.
if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce)" != "Disabled" ]; then
  setsebool -P httpd_can_network_connect 1 || note "setsebool failed: Nginx may answer 502 until it is allowed to connect."
fi
nginx -t
systemctl enable --now nginx >/dev/null 2>&1 || true
systemctl reload nginx

# -------------------------------------------------------------- firewall
say "Firewall of the machine: ports 80 and 443"
if command -v firewall-cmd >/dev/null 2>&1 && systemctl is-active --quiet firewalld; then
  firewall-cmd --permanent --add-service=http --add-service=https >/dev/null
  firewall-cmd --reload >/dev/null
  note "Opened in firewalld."
elif command -v iptables >/dev/null 2>&1 && iptables -S INPUT 2>/dev/null | grep -q -- "-j REJECT"; then
  # Oracle's Ubuntu images come with iptables rules that end in a REJECT.
  # (Oracle advises against ufw on them: it can cut the boot volume off.)
  for port in 80 443; do
    if ! iptables -C INPUT -p tcp -m state --state NEW -m tcp --dport "$port" -j ACCEPT 2>/dev/null; then
      line="$(iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" { print $1; exit }')"
      iptables -I INPUT "${line:-1}" -p tcp -m state --state NEW -m tcp --dport "$port" -j ACCEPT
    fi
  done
  if command -v netfilter-persistent >/dev/null 2>&1; then
    netfilter-persistent save >/dev/null
    note "Opened in iptables and saved."
  else
    note "Opened in iptables, but NOT saved: they are gone after a restart of the machine. Install iptables-persistent and run 'netfilter-persistent save'."
  fi
else
  note "No rule of the machine blocks them; nothing was changed."
fi

# ---------------------------------------------------------------- summary
HOST_KEYS="$(ssh-keyscan -t ed25519 localhost 2>/dev/null | sed "s/^localhost/<the address of this server>/" || true)"
cat <<EOF

== Done. What is left, in this order:

 1. Oracle Cloud console: allow TCP 80 and 443 from 0.0.0.0/0 in the security
    list (or network security group) of this instance. SSH (22) must be
    reachable for GitHub's runners; the account '$APP_USER' takes keys only.

 2. DNS: point $HOST at the public IP address of this server (an A record).
    Use a reserved public IP, so that it survives a restart of the instance.

 3. The certificate, once the name resolves:
      sudo certbot --nginx -d $HOST --agree-tos --redirect -m <your email> -n
    certbot renews it by itself (check: systemctl list-timers | grep certbot).

 4. radhe-api: add https://$HOST to CORS_ORIGINS and restart the API.
    The cookies of the API must cover this host (COOKIE_DOMAIN is the shared
    parent domain), or nobody can sign in here.

 5. GitHub, environment 'oracle' of the repository:
      secret   ORACLE_HOST         the public address of this server
      secret   ORACLE_USER         $APP_USER
      secret   ORACLE_SSH_KEY      the PRIVATE half of the deploy key
      secret   ORACLE_KNOWN_HOSTS  the line(s) below, with the address filled in
      variable ORACLE_ADMIN_URL    https://$HOST

${HOST_KEYS:-    (run: ssh-keyscan -t ed25519 <the address of this server>)}

 6. Deploy:  git push origin main:production/oracle

 Afterwards on this server:
      systemctl status radhe-admin        journalctl -u radhe-admin -f
      sudo -u $APP_USER $APP_DIR/bin/release list
      sudo -u $APP_USER $APP_DIR/bin/release rollback
EOF
