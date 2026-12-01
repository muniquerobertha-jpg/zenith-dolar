# ZENITH DÓLAR — imagem de produção (sem dependências externas)
FROM node:22-alpine
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/app/data/zenith.db
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY shared ./shared
COPY public ./public
RUN mkdir -p /app/data && chown -R node:node /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
