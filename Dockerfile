# Standalone lobby / signaling / relay server for online play.
#
#   docker build -t mlb-server .
#   docker run -d -p 7380:7380 -v mlb-data:/data -e MLB_SERVER_NAME="My Server" mlb-server
#
# Players connect with ws://<host>:7380 (put it behind a TLS proxy for wss://).
# It also hosts the private download page and game updates: copy release
# files into the volume's releases/ folder (docker cp ... <container>:/data/releases/)
# and the secret link is printed in `docker logs` (and kept in /data/releases/.download-key).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json ./
COPY electron ./electron
COPY shared ./shared
COPY server ./server
COPY src/engine/net/lobby.ts ./src/engine/net/lobby.ts
RUN npx tsc -p electron/tsconfig.json

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production MLB_HOST=0.0.0.0 MLB_PORT=7380 MLB_RELEASES_DIR=/data/releases
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist-electron/server ./dist-electron/server
COPY --from=build /app/dist-electron/shared ./dist-electron/shared
COPY --from=build /app/dist-electron/src ./dist-electron/src
RUN mkdir -p /data/releases && chown -R node:node /data
VOLUME /data
USER node
EXPOSE 7380
CMD ["node", "dist-electron/server/main.js"]
