# Red Belt ERP container image (one image, three uses: api, web, migrate).
# Build from the repository root:  docker build -f infrastructure/Dockerfile -t redbelt-erp .
# API_URL is where the web app forwards /api/v1/*. Next.js fixes it at build time. The default suits
# one container running both (render.yaml); compose.yaml passes http://api:4000.
FROM node:22-bookworm AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 CI=true
RUN corepack enable
WORKDIR /repo
COPY . .
# Optional: behind a company proxy that inspects HTTPS, pass its CA certificate as a build secret:
#   docker build --secret id=extra_ca,src=proxy-ca.crt ...   (nothing is kept in the image)
RUN --mount=type=secret,id=extra_ca,required=false \
    NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca pnpm install --frozen-lockfile
ARG API_URL=http://127.0.0.1:4000
RUN pnpm --filter @redbelt/shared run build \
 && pnpm --filter @redbelt/api run build \
 && API_URL=$API_URL pnpm --filter @redbelt/web run build

# Full (not slim) image: Prisma's migration engine needs OpenSSL for encrypted connections to a
# managed database, and the slim image lacks it.
FROM node:22-bookworm AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo
COPY --from=build --chown=node:node /repo /repo
USER node
EXPOSE 4000 3000
# Default: the API. compose.yaml overrides the command for web and migrate.
CMD ["node", "--enable-source-maps", "apps/api/dist/main.js"]
