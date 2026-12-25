# BandSprint server — Cloud Run image.
# Node 24 is required: Firebase packages in this project need Node >= 24.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:24-slim AS run
WORKDIR /app
ENV NODE_ENV=production
# ffmpeg is required at runtime: the dialogue stitcher shells out to it
# for calibrated pauses + loudnorm mastering (I=-16 TP=-1.5). Without it
# stitching silently falls back to unmastered segment concat. The
# build-time `ffmpeg -version` fails the image build if the binary is
# missing/broken, so a bad image never ships. NOTE: this only covers
# Docker/Cloud Run deploys — Render's native Node runtime (render.yaml
# `runtime: node`) does not use this Dockerfile; see
# docs/LISTENING-AUDIO-CACHE.md.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/* \
  && ffmpeg -version | head -n 1
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
COPY server.ts ./
COPY src ./src
COPY scripts ./scripts
# Cloud Run injects PORT (default 8080) and probes /healthz.
EXPOSE 8080
CMD ["./node_modules/.bin/tsx", "server.ts"]
