# Public hosting image (any host that runs Docker: Fly.io, Render, Railway, Google Cloud Run, a VPS...)
FROM node:24-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production HOST=0.0.0.0 TRUST_PROXY=1 PORT=8080
EXPOSE 8080
CMD ["node", "server/index.ts"]
