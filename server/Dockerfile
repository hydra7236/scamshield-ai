FROM node:20-bookworm-slim AS build

WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
COPY server/package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund
COPY server/src ./src

FROM node:20-bookworm-slim

ENV NODE_ENV=production \
  DATABASE_PATH=/data/scamshield.sqlite
WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/src ./src
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
USER node
EXPOSE 3001
CMD ["node", "src/index.js"]
