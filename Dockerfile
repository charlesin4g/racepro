FROM node:22-bookworm-slim AS deps
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=deps /app/backend /app/backend
COPY backend/ backend/
COPY shared/ shared/
COPY frontend/dist/ frontend/dist/
RUN test -s frontend/dist/status.json
COPY readonly.mjs admin*.mjs ./
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=8s --start-period=15s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:8080/api/v1/races').then(async r=>{if(!r.ok||!Array.isArray(await r.json()))process.exit(1)})"]
CMD ["node","readonly.mjs"]
