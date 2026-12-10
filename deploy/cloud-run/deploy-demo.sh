#!/usr/bin/env bash
# Builds the current commit and deploys it as the online demo on Cloud Run (docs/cloud-demo.md).
# Run from any folder after the one-time setup in that document:
#   CLOUDSDK_ACTIVE_CONFIG_NAME=veasna deploy/cloud-run/deploy-demo.sh
# Optional: VEASNA_GCP_PROJECT, VEASNA_GCP_REGION and VEASNA_GCP_ACCOUNT override the defaults.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PROJECT="${VEASNA_GCP_PROJECT:-veasna-cloud-pilot-261210}"
REGION="${VEASNA_GCP_REGION:-asia-southeast1}"
REPOSITORY="veasna-demo"
BACKEND="veasna-demo-backend"
FRONTEND="veasna-demo-frontend"
TIME_ZONE="Asia/Phnom_Penh"

gc() { gcloud --quiet --project "$PROJECT" ${VEASNA_GCP_ACCOUNT:+--account "$VEASNA_GCP_ACCOUNT"} "$@"; }

# The demo always matches a commit, so a deployed version can be found again.
if [ -n "$(git -C "$ROOT" status --porcelain -- apps shared deploy package.json package-lock.json .dockerignore .gcloudignore)" ]; then
  echo "Commit or stash your changes first: the demo is deployed from the current commit." >&2
  exit 1
fi
TAG="$(git -C "$ROOT" rev-parse --short=12 HEAD)"

# Cloud Run addresses are fixed by service name, project number and region, so the frontend
# can be built with the backend's address before either is deployed.
NUMBER="$(gc projects describe "$PROJECT" --format='value(projectNumber)')"
BACKEND_URL="https://$BACKEND-$NUMBER.$REGION.run.app"
FRONTEND_URL="https://$FRONTEND-$NUMBER.$REGION.run.app"
IMAGE_BASE="$REGION-docker.pkg.dev/$PROJECT/$REPOSITORY"

echo "Building commit $TAG"
gc builds submit "$ROOT" --region "$REGION" \
  --config "$ROOT/deploy/cloud-run/cloudbuild.yaml" \
  --substitutions "_IMAGE_BASE=$IMAGE_BASE,_TAG=$TAG,_BACKEND_URL=$BACKEND_URL"

# One backend instance: live updates (Socket.IO) and the day-end job assume a single server,
# as on the clinic host. Each open browser holds one connection, well under the concurrency.
gc run deploy "$BACKEND" --region "$REGION" --image "$IMAGE_BASE/backend:$TAG" \
  --allow-unauthenticated --port 8080 \
  --cpu 1 --memory 512Mi --min-instances 0 --max-instances 1 --concurrency 80 \
  --timeout 3600 --session-affinity \
  --set-env-vars "TZ=$TIME_ZONE,TRUST_PROXY=1,NEXT_PUBLIC_FRONTEND_URL=$FRONTEND_URL,BACKUP_INTERVAL_HOURS=0" \
  --set-secrets "DATABASE_URL=veasna-demo-database-url:latest,JWT_SECRET=veasna-demo-jwt-secret:latest"

gc run deploy "$FRONTEND" --region "$REGION" --image "$IMAGE_BASE/frontend:$TAG" \
  --allow-unauthenticated --port 8080 \
  --cpu 1 --memory 512Mi --min-instances 0 --max-instances 2 \
  --set-env-vars "TZ=$TIME_ZONE"

echo
echo "Demo deployed from commit $TAG"
echo "  App:     $FRONTEND_URL"
echo "  Backend: $BACKEND_URL/health"
