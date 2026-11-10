# 10x Blocker learning server. Build from the repository root:  docker build -t driftguard-server .
# For a real deployment use compose.yaml (HTTPS, restarts, limits) and follow DEPLOY.md.
FROM node:22-alpine
WORKDIR /app
COPY extension/src/core ./extension/src/core
COPY server ./server
RUN mkdir -p /data && chown node:node /data
ENV PORT=8787 DATA_DIR=/data NODE_ENV=production
VOLUME /data
EXPOSE 8787
USER node
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD wget -qO- http://127.0.0.1:8787/health >/dev/null || exit 1
CMD ["node", "server/server.js"]
