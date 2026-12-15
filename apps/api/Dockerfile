FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/eval-core/package.json ./packages/eval-core/package.json
COPY packages/sdk-node/package.json ./packages/sdk-node/package.json
COPY packages/sdk-react/package.json ./packages/sdk-react/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY apps/dashboard/package.json ./apps/dashboard/package.json
COPY apps/demo-store/package.json ./apps/demo-store/package.json

RUN npm ci --ignore-scripts

COPY tsconfig.base.json ./
COPY packages/eval-core ./packages/eval-core
COPY apps/api ./apps/api

RUN npm run --workspace=@switchyard/eval-core build \
  && npm run --workspace=@switchyard/api prisma:generate \
  && npm run --workspace=@switchyard/api build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

RUN addgroup -S switchyard && adduser -S switchyard -G switchyard

COPY --from=builder /app/package.json /app/package-lock.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/eval-core/package.json ./packages/eval-core/package.json
COPY --from=builder /app/packages/eval-core/dist ./packages/eval-core/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/prisma ./apps/api/prisma

USER switchyard
EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "npx --workspace=@switchyard/api prisma migrate deploy && node apps/api/dist/index.js"]
