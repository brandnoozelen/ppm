#!/usr/bin/env bash
# Rolls out a green main commit to mittwald (project p-flw0r0 "Ticket").
#
#   scripts/deploy.sh            deploys HEAD of main (image built by CI: sha-<commit>)
#   scripts/deploy.sh --lokal    same, but without GitHub Actions: runs the CI checks locally
#                                (typecheck, lint, unit, db tests, build incl. bundle budget),
#                                builds the image from `git archive HEAD` with Docker Desktop and
#                                pushes it to ghcr.io (gh token needs write:packages). E2E is not
#                                run locally – use only when CI is unavailable.
#
# Preconditions: on main, clean tree, CI green for HEAD (the CI job "image" pushed the image),
# or --lokal.
# Secrets are read from the running stack and handed to `mw` in a mode-600 temp file that is
# deleted afterwards; nothing is printed. On the very first deploy POSTGRES_PASSWORD and
# BETTER_AUTH_SECRET are generated once; afterwards they always come from the running stack.
# SMTP_PASSWORD and BETA_ALLOWED_DOMAINS keep their deployed values unless set in the environment
# (BETA_ALLOWED_DOMAINS=studioluy.de,firma.de scripts/deploy.sh; BETA_ALLOWED_DOMAINS=" " opens registration). Same for SUPERADMIN_EMAILS (/admin)
# and TESTER_EMAILS (single testers allowed despite freemail block and beta; TESTER_EMAILS=" " empties it),
# MATOMO_SITE_ID and MATOMO_TOKEN (Matomo on public pages; both needed, MATOMO_TOKEN=" " switches it off).
# INTEGRATION_SECRET (key for stored integration tokens, ADR 008) is generated once when the stack has none
# and always kept afterwards – a new value would make every stored ClickUp token unreadable.
#
# Needs: gh, mw, jq, curl, openssl.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PROJECT=p-flw0r0
URL=https://app.inhouseticket.com

schritt() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
fehler() { printf '\033[31mFEHLER: %s\033[0m\n' "$*" >&2; exit 1; }

schritt "Stand"
[[ "$(git rev-parse --abbrev-ref HEAD)" == "main" ]] || fehler "nicht auf main"
git diff --quiet HEAD -- || fehler "nicht committete Änderungen"
git fetch -q origin main
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || fehler "HEAD ist nicht origin/main – erst pushen"
SHA="$(git rev-parse HEAD)"
TAG="sha-$SHA"
echo "Commit $(git log --oneline -1)"

if [[ "${1:-}" == "--lokal" ]]; then
  schritt "Prüfungen lokal (statt CI)"
  pnpm install --frozen-lockfile >/dev/null
  pnpm typecheck
  pnpm lint
  pnpm test
  pnpm test:db
  pnpm build >/dev/null
  node scripts/check-bundle-budget.mjs

  schritt "Image bauen und pushen ($TAG)"
  export PATH="$PATH:/Applications/Docker.app/Contents/Resources/bin"
  IMAGE=ghcr.io/brandnoozelen/ppm
  BUILD_DIR="$(mktemp -d)"
  git archive HEAD | tar -x -C "$BUILD_DIR"
  gh auth token | docker login ghcr.io -u "$(gh api user -q .login)" --password-stdin >/dev/null
  docker build --platform linux/amd64 --build-arg "APP_VERSION=$TAG" -t "$IMAGE:$TAG" -t "$IMAGE:main" "$BUILD_DIR"
  rm -rf "$BUILD_DIR"
  docker push -q "$IMAGE:$TAG"
  docker push -q "$IMAGE:main"
else
  CI="$(gh run list --commit "$SHA" --workflow CI --json conclusion,status -q '.[0] | "\(.status) \(.conclusion)"')"
  [[ "$CI" == "completed success" ]] || fehler "CI für $SHA nicht grün (${CI:-kein Lauf}) – ohne CI: scripts/deploy.sh --lokal"
fi

schritt "Stack"
STATE="$(mw stack list -p "$PROJECT" -o json 2>/dev/null)"
STACK="$(jq -r '.[0].id // empty' <<<"$STATE")"
[[ -n "$STACK" ]] || fehler "kein Container-Stack im Projekt – in mStudio unter Container einmal anlegen"
env_of() { jq -r --arg s "$1" --arg k "$2" '.[0].services[]? | select(.serviceName==$s) | .deployedState.envs[$k] // empty' <<<"$STATE"; }

ENVFILE="$(mktemp)"
chmod 600 "$ENVFILE"
trap 'rm -f "$ENVFILE"' EXIT

PG="$(env_of postgres POSTGRES_PASSWORD)"
AUTH="$(env_of app BETTER_AUTH_SECRET)"
SERVICES="$(jq -r '[.[0].services[]?.serviceName] | join(" ")' <<<"$STATE")"
FORCE=()
if [[ -z "$PG" || -z "$AUTH" ]]; then
  # Never regenerate secrets while our database exists – that would lock the app out of its data.
  [[ " $SERVICES " != *" postgres "* ]] || fehler "postgres läuft, aber Secrets nicht lesbar – Abbruch"
  echo "Erster Deploy: Datenbank-Passwort und Auth-Secret werden erzeugt (nicht ausgegeben)."
  PG="$(openssl rand -hex 24)"
  AUTH="$(openssl rand -base64 32)"
  # mStudio needs a first container to create the stack (e.g. nginx:alpine); it gets replaced.
  if [[ -n "$SERVICES" ]]; then
    echo "Platzhalter im Stack wird ersetzt: $SERVICES"
    FORCE=(-f)
  fi
fi
SMTP="${SMTP_PASSWORD:-$(env_of app SMTP_PASSWORD)}"
BETA="${BETA_ALLOWED_DOMAINS:-$(env_of app BETA_ALLOWED_DOMAINS)}"
BETA="${BETA// /}"
SUPER="${SUPERADMIN_EMAILS:-$(env_of app SUPERADMIN_EMAILS)}"
TESTERS="${TESTER_EMAILS:-$(env_of app TESTER_EMAILS)}"
TESTERS="${TESTERS// /}"
INDEX="${SITE_INDEXABLE:-$(env_of app SITE_INDEXABLE)}"
MSITE="${MATOMO_SITE_ID:-$(env_of app MATOMO_SITE_ID)}"
MTOKEN="${MATOMO_TOKEN:-$(env_of app MATOMO_TOKEN)}"
MTOKEN="${MTOKEN// /}"
INTEG="$(env_of app INTEGRATION_SECRET)"
if [[ -z "$INTEG" ]]; then
  echo "INTEGRATION_SECRET fehlt im Stack – wird einmalig erzeugt (nicht ausgegeben)."
  INTEG="$(openssl rand -base64 32)"
fi
[[ -n "$SMTP" ]] || echo "Hinweis: SMTP_PASSWORD fehlt – Anmeldelinks können nicht verschickt werden. Setzen mit: scripts/set-smtp-password.sh"
[[ -n "$BETA" ]] && echo "Beta-Domains: $BETA" || echo "Hinweis: BETA_ALLOWED_DOMAINS leer – Registrierung ist OFFEN."
[[ "$INDEX" == "true" ]] && echo "Suchmaschinen: Indexierung AN" || echo "Suchmaschinen: noindex (Beta)"
[[ -n "$SUPER" ]] && echo "Superadmins: $(echo "$SUPER" | tr ',' '\n' | grep -c .)" || echo "Hinweis: kein Superadmin (SUPERADMIN_EMAILS leer)."
[[ -z "$TESTERS" ]] || echo "Tester (Freemail-Ausnahme): $(echo "$TESTERS" | tr ',' '\n' | grep -c .)"
[[ -n "$MSITE" && -n "$MTOKEN" ]] && echo "Matomo: an (Site $MSITE)" || echo "Matomo: aus"

{
  printf 'IMAGE_TAG=%s\n' "$TAG"
  printf 'POSTGRES_PASSWORD=%s\n' "$PG"
  printf 'BETTER_AUTH_SECRET=%s\n' "$AUTH"
  printf 'SMTP_HOST=%s\n' "mail.agenturserver.de"
  printf 'SMTP_PORT=%s\n' "465"
  printf 'SMTP_PASSWORD=%s\n' "$SMTP"
  printf 'BETA_ALLOWED_DOMAINS=%s\n' "$BETA"
  printf 'SUPERADMIN_EMAILS=%s\n' "$SUPER"
  printf 'TESTER_EMAILS=%s\n' "$TESTERS"
  printf 'SITE_INDEXABLE=%s\n' "$INDEX"
  printf 'MATOMO_SITE_ID=%s\n' "$MSITE"
  printf 'MATOMO_TOKEN=%s\n' "$MTOKEN"
  printf 'INTEGRATION_SECRET=%s\n' "$INTEG"
} >"$ENVFILE"

schritt "Ausrollen ($TAG)"
mw stack deploy -s "$STACK" -c infra/mittwald-stack.yml --env-file "$ENVFILE" -q ${FORCE[@]+"${FORCE[@]}"} >/dev/null
rm -f "$ENVFILE"

schritt "Prüfen"
for i in $(seq 1 60); do
  V="$(curl -sf -m 5 "$URL/api/health" | jq -r '.version // empty' 2>/dev/null || true)"
  # /api/health reports the short form "sha-<7 hex>" (src/app/api/health/route.ts).
  [[ "$V" == "sha-${SHA:0:7}" ]] && { echo "Live: $URL ($TAG) nach ${i}×5 s"; exit 0; }
  sleep 5
done
fehler "Neue Version nach 5 Minuten nicht erreichbar – Logs: mw container logs -p $PROJECT app"
