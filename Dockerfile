# syntax=docker/dockerfile:1
# Obraz produkcyjny Life OS: `output: "standalone"` z Next.js i skompilowane migracje (docs/wdrozenie.md).

ARG NODE_IMAGE=node:24-slim

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
ENV CI=true
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir=/pnpm-store

FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV CI=true NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Moduły serwera czytają zmienne przy imporcie, a `next build` je importuje. Atrapy są tylko w tym kroku:
# nie łączą się z niczym, nie trafiają do kolejnego etapu, a prawdziwe wartości przychodzą przy starcie kontenera.
RUN BETTER_AUTH_URL=http://build.invalid \
    BETTER_AUTH_SECRET=build-placeholder-not-a-secret \
    APP_DATABASE_URL=postgresql://build.invalid/life_os \
    AUTH_DATABASE_URL=postgresql://build.invalid/life_os \
    SMTP_URL=smtp://build.invalid \
    MAIL_FROM=build@build.invalid \
    pnpm run build \
 && pnpm run build:migrate

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
# HOSTNAME: Docker ustawia go na identyfikator kontenera, a server.js nasłuchuje pod tą nazwą.
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
# Pliki należą do roota i są tylko do odczytu dla procesu; zapisywalny jest wyłącznie cache Next.js.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/dist/migrate.cjs ./migrate.cjs
RUN mkdir -p .next/cache && chown node:node .next/cache
USER node
EXPOSE 3000
# Tylko żywotność procesu (bez bazy): kontener „unhealthy” Traefik wycina z routingu, więc awaria bazy dawałaby 404
# z proxy zamiast 503 z aplikacji. Pełne sprawdzenie z bazą to /zdrowie (zewnętrzny monitor).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/zdrowie/proces').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Migracje: `node migrate.cjs` z MIGRATION_DATABASE_URL, osobnym poleceniem przed startem nowej wersji.
CMD ["node", "server.js"]
