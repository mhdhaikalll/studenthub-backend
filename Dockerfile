# syntax=docker/dockerfile:1

# bcrypt ships prebuilt binaries for glibc and musl, but Prisma's engine needs
# OpenSSL, which the slim base does not include.
FROM node:26-bookworm-slim AS base
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ---- build: compile TypeScript and generate the Prisma client ----
FROM base AS build
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npx prisma generate && npm run build

# The runtime needs the Prisma CLI for `migrate deploy`, but nothing else from
# devDependencies. Prune first, then add the CLI back and regenerate against the
# pruned tree, so the copied client matches the modules that ship.
RUN npm prune --omit=dev \
    && npm install --no-save --no-package-lock prisma@6.19.3 \
    && npx prisma generate

# ---- runtime ----
FROM base AS runtime
# Node 22 ships npm 10, whose bundled cross-spawn fails the release scan
# (CVE-2026-137199). npx is needed here for `prisma migrate deploy`.
RUN npm install -g npm@11.21.3 && npm cache clean --force
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY prisma ./prisma
COPY package.json ./
COPY docker/entrypoint.sh ./entrypoint.sh
RUN chmod +x ./entrypoint.sh \
    && mkdir -p /app/upload \
    && chown -R node:node /app
USER node
EXPOSE 3000

# Build metadata shown on the admin System page. Declared last: a new commit
# changes these, and nothing above should rebuild because of it.
ARG GIT_SHA=unknown
ARG BUILD_TIME=
ENV GIT_SHA=$GIT_SHA BUILD_TIME=$BUILD_TIME

# The banner on / is public, so it proves the HTTP process answers without a token.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["./entrypoint.sh"]
