# Build context: repository root (needs the `shared` workspace).
FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --workspace server --workspace shared --include-workspace-root --ignore-scripts

COPY shared shared
COPY server server
RUN npx --workspace server prisma generate

WORKDIR /app/server
EXPOSE 3000
# migrations -> seed (only fills an empty DB) -> API (TypeScript run directly by tsx)
CMD ["sh", "-c", "npx prisma migrate deploy && npm run seed && npm start"]
