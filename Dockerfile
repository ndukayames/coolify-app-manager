# syntax=docker/dockerfile:1.7
# Codeva Console production image.
# - Multi-stage: compilers, dev dependencies and source stay in the build stages.
# - Final image: Next standalone server, owned by root, run as uid 1001 (can't modify its own code).
# - No build args or secrets: real env vars are only given to the running container.
# Runtime hardening (read-only root, tmpfs, dropped capabilities) is set on the container; see README.

ARG NODE_IMAGE=node:22.23.5-bookworm-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# Toolchain for better-sqlite3's native module if no prebuilt binary matches.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
WORKDIR /app
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Placeholders so modules can load during `next build`. Not real values; not in the final image.
RUN BETTER_AUTH_SECRET=build-placeholder-not-a-secret-0000000000 \
    BETTER_AUTH_URL=http://localhost:3000 \
    DATABASE_PATH=/tmp/build.db \
    npm run build \
 && npm run build:scripts

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
# Unprivileged user; remove package managers the app never needs at runtime.
RUN groupadd --system --gid 1001 console \
 && useradd --system --uid 1001 --gid console --no-create-home --shell /usr/sbin/nologin console \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/dist-scripts ./scripts
# Only the data volume and Next's cache are writable by the app.
RUN mkdir -p /app/data /app/.next/cache \
 && chown console:console /app/data /app/.next/cache
USER 1001:1001
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/auth/ok').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
