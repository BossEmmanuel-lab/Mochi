# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
COPY engine/package.json engine/
COPY mcp-server/package.json mcp-server/
COPY web/package.json web/

RUN npm ci

COPY engine engine
COPY mcp-server mcp-server
COPY web web

RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV MOCHI_WS_PORT=4173

COPY package.json package-lock.json ./
COPY engine/package.json engine/
COPY mcp-server/package.json mcp-server/
COPY web/package.json web/

RUN npm ci --omit=dev

COPY --from=builder /app/engine/dist engine/dist
COPY --from=builder /app/mcp-server/dist mcp-server/dist
COPY --from=builder /app/web/dist web/dist

EXPOSE 4173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4173/api/health || exit 1

CMD ["node", "mcp-server/dist/index.js", "--http"]
