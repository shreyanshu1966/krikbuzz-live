FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/engine/package.json packages/engine/
COPY packages/shared/package.json packages/shared/
COPY packages/store/package.json packages/store/
COPY packages/ai/package.json packages/ai/
RUN npm ci --omit=dev -w apps/server -w apps/worker
COPY packages packages
COPY apps/server apps/server
COPY apps/worker apps/worker
USER node
CMD ["node", "apps/server/src/index.js"]
