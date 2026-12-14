# syntax=docker/dockerfile:1
# Zwei Ziele aus demselben Repository: `api` (Fastify) und `web` (Nginx mit statischem Frontend).

FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/calc/package.json packages/calc/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS build
# Name und E-Mail für die Datenschutzseite (nur Beschriftung, keine Anschrift)
ARG VITE_LEGAL_NAME=
ARG VITE_LEGAL_EMAIL=
COPY . .
RUN pnpm --filter @myfood/web build

# --- API -----------------------------------------------------------------------------------
# Die Workspace-Pakete liefern TypeScript-Quellen; die API läuft daher mit tsx statt aus einem
# kompilierten Bundle. Das ist für einen Familien-Server schnell genug und hält Migrationen,
# CLI-Werkzeuge und Server auf demselben Weg.
FROM deps AS api
ENV NODE_ENV=production API_HOST=0.0.0.0 API_PORT=3000 UPLOAD_DIR=/data/uploads
COPY apps/api apps/api
COPY packages packages
RUN mkdir -p /data/uploads && chown -R node:node /data /app/apps/api
USER node
WORKDIR /app/apps/api
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node_modules/.bin/tsx src/db/migrate.ts && exec node_modules/.bin/tsx src/server.ts"]

# --- Web -----------------------------------------------------------------------------------
FROM nginx:1.27-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/build /usr/share/nginx/html
EXPOSE 80
