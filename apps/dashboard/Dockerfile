FROM node:20-alpine AS builder
WORKDIR /app

ARG VITE_API_URL=""
ARG VITE_DEMO_URL=""
ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_DEMO_URL=${VITE_DEMO_URL}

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
COPY packages/sdk-react ./packages/sdk-react
COPY apps/dashboard ./apps/dashboard

RUN npm run --workspace=@switchyard/eval-core build \
  && npm run --workspace=@switchyard/sdk-react build \
  && npm run --workspace=@switchyard/dashboard build

FROM nginx:1.27-alpine AS runner

COPY apps/dashboard/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/dashboard/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:80/ || exit 1
