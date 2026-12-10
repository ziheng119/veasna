# Frontend image for the online demo on Cloud Run (docs/cloud-demo.md). Build from the repo root.
FROM node:22-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# Every workspace's package.json is needed for npm ci to accept the shared lockfile.
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY apps/desktop/package.json apps/desktop/
RUN npm ci --workspace apps/frontend && npm cache clean --force

COPY shared shared
COPY apps/frontend apps/frontend

# The backend's public address is fixed into the browser code at build time.
ARG NEXT_PUBLIC_BACKEND_URL
RUN test -n "$NEXT_PUBLIC_BACKEND_URL" || (echo "NEXT_PUBLIC_BACKEND_URL build argument is required" && exit 1)
ENV NEXT_PUBLIC_BACKEND_URL=$NEXT_PUBLIC_BACKEND_URL
# Build-only packages stay: next start needs TypeScript to read next.config.ts.
RUN npm run build --workspace apps/frontend && rm -rf apps/frontend/.next-production/cache

ENV NODE_ENV=production
USER node
WORKDIR /app/apps/frontend
# Starts Next.js directly: the clinic's startProduction.js runs backend checks that do not apply.
CMD ["sh", "-c", "exec node /app/node_modules/next/dist/bin/next start -H 0.0.0.0 -p \"${PORT:-8080}\""]
