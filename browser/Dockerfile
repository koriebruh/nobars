FROM node:22-bookworm-slim AS gecko
WORKDIR /app
COPY node_modules/playwright-core/ node_modules/playwright-core/
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/gecko
RUN node node_modules/playwright-core/cli.js install firefox

FROM node:22-bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    xvfb xdotool openbox ffmpeg pulseaudio pulseaudio-utils socat ca-certificates \
    libgtk-3-0 libasound2 libdbus-glib-1-2 libx11-xcb1 libxt6 libgl1 libgl1-mesa-dri \
    fonts-liberation fonts-noto-color-emoji fonts-noto-cjk fonts-dejavu-core \
    $([ "$(dpkg --print-architecture)" = amd64 ] && echo intel-media-va-driver) \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=gecko /opt/gecko /opt/gecko
COPY --from=gecko /app/node_modules /app/node_modules
COPY browser/worker.mjs browser/tabs.mjs browser/filter.mjs browser/start.sh ./
ENV DISPLAY=:99 HOME=/tmp/nobar XDG_RUNTIME_DIR=/tmp/nobar/run PLAYWRIGHT_BROWSERS_PATH=/opt/gecko
USER node
CMD ["sh","start.sh"]
