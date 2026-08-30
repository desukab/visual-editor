#!/usr/bin/env bash
#
# deploy.sh - one-command deploy of the Visual Editor render service.
#
# Prerequisites (run once, on a machine with Java/Node - NOT on the phone/Termux):
#   1. AWS credentials:  aws configure   (or export AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY)
#   2. Remotion commercial license token for SSR/Lambda (required for production rendering):
#        export REMOTION_AUTH_TOKEN=<your-license-token>
#      See https://www.remotion.dev/docs/license
#
# What it does:
#   - installs render-service deps
#   - deploys the Remotion Lambda function (Chrome + ffmpeg preinstalled)
#   - creates a Remotion site for the composition (your serveUrl)
#   - prints the exact env vars you need, and optionally starts the HTTP service
#
# Usage:
#   ./deploy.sh                     # deploy + print env vars
#   ./deploy.sh --serve             # deploy, then run the HTTP service on :8787
#   ./deploy.sh --region us-east-1  # pick a region (default REMOTION_REGION or us-east-1)
#   ./deploy.sh --skip-license      # deploy without confirming the license token
#
set -euo pipefail

cd "$(dirname "$0")"

# --- Parse args -----------------------------------------------------
REGION="${REMOTION_REGION:-us-east-1}"
SERVE=0
while [ "$#" -gt 0 ]; do
  case "$1" in
    --serve)        SERVE=1; shift ;;
    --skip-license) export SKIP_LICENSE=1; shift ;;
    --region)       REGION="${2:-}"; shift 2 ;;
    *) echo "Unknown arg: $1"; exit 1 ;;
  esac
done
: "${REGION:?--region requires a value}"

echo "==> Region: $REGION"

# --- 1. Dependencies ------------------------------------------------
if [ ! -d node_modules ]; then
  echo "==> Installing render-service dependencies..."
  npm install
fi

# --- 2. Remotion license check -------------------------------------
if [ -z "${REMOTION_AUTH_TOKEN:-}" ] && [ "${SKIP_LICENSE:-0}" != "1" ]; then
  echo "!! REMOTION_AUTH_TOKEN is not set."
  echo "   SSR/Lambda rendering requires a Remotion commercial license token."
  echo "   Set it and re-run:  export REMOTION_AUTH_TOKEN=<token>"
  echo "   Or re-run with --skip-license to deploy anyway (renders may still fail)."
  exit 1
fi

# --- 3. Deploy the Lambda function ----------------------------------
echo "==> Deploying Remotion Lambda function..."
set +e
FUNCTION_OUTPUT="$(npx remotion lambda functions deploy --region "$REGION" 2>&1)"
RC=$?
set -e
echo "$FUNCTION_OUTPUT"
if [ "$RC" -ne 0 ]; then
  echo "!! function deploy failed (exit $RC). Check AWS creds + license."
  exit "$RC"
fi

# The Remotion CLI prints the region at the end and the function name
# looks like "remotion-render-<region>-<hash>". Grab the last match.
FUNCTION_NAME="$(echo "$FUNCTION_OUTPUT" | grep -oE 'remotion-render-[a-z0-9]{8}' | tail -1 || true)"
echo "    function: ${FUNCTION_NAME:-<see output above>}"

# --- 4. Create the site (serveUrl) ---------------------------------
echo "==> Creating Remotion site for the composition..."
set +e
SITE_OUTPUT="$(npx remotion lambda sites create src/render-app.tsx serve-public/visual-editor --region "$REGION" 2>&1)"
RC=$?
set -e
echo "$SITE_OUTPUT"
if [ "$RC" -ne 0 ]; then
  echo "!! site create failed (exit $RC)."
  exit "$RC"
fi

SERVE_URL="$(echo "$SITE_OUTPUT" | grep -oE 'https://[^ )]+' | tail -1 || true)"

echo ""
echo "=============================================================="
echo " Deploy complete."
echo " Set these env vars to run the HTTP service (or hand to CI):"
echo "=============================================================="
echo "  export REMOTION_REGION=$REGION"
echo "  export REMOTION_SERVE_URL=${SERVE_URL:-<from output>}"
echo "  export REMOTION_FUNCTION_NAME=${FUNCTION_NAME:-<from output>}"
echo ""
echo " Then start the service (listens on :8787):"
echo "   REMOTION_REGION=$REGION REMOTION_SERVE_URL=${SERVE_URL:-...} REMOTION_FUNCTION_NAME=${FUNCTION_NAME:-...} npm run serve"
echo ""
echo " Finally, point the app at it (in the repo root) and rebuild the APK:"
echo "   VITE_RENDER_SERVICE_URL=http://<this-host>:8787 npm run build:web && npx cap sync android"

# --- Optional: run the service -------------------------------------
if [ "$SERVE" = "1" ]; then
  echo ""
  echo "==> Starting HTTP service on :8787..."
  export REMOTION_REGION REMOTION_SERVE_URL REMOTION_FUNCTION_NAME
  exec npm run serve
fi
