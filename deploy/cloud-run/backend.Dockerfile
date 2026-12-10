# Backend image for the online demo on Cloud Run (docs/cloud-demo.md). Build from the repo root.
FROM node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production

# Every workspace's package.json is needed for npm ci to accept the shared lockfile.
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY apps/desktop/package.json apps/desktop/
RUN npm ci --workspace apps/backend --omit=dev && npm cache clean --force

COPY shared shared
COPY apps/backend apps/backend

USER node
# Cloud Run sets PORT; the server listens on it.
CMD ["node", "apps/backend/scripts/startProduction.js"]
