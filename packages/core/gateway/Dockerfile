# syntax=docker/dockerfile:1.7

FROM node:20-alpine AS builder

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

RUN corepack enable

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY packages ./packages

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @clawos/gateway... build

FROM node:20-alpine AS runtime

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV NODE_ENV=production

RUN corepack enable

WORKDIR /app

RUN addgroup -S clawos && adduser -S clawos -G clawos

COPY --from=builder /app /app

USER clawos

EXPOSE 18789

CMD ["node", "packages/core/gateway/dist/server.js"]
