FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node . .
RUN mkdir -p /historique && chown node:node /historique
USER node
CMD ["node", "node_modules/node-red/red.js", "--userDir", "/tmp/nodered-s5", "--settings", "/app/sconfiguration.js"]