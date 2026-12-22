FROM node:22-bookworm-slim

# poppler-utils is only used by the raster fallback (rotated or unparseable PDFs).
RUN apt-get update \
 && apt-get install -y --no-install-recommends poppler-utils \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src

ENV NODE_ENV=production TEMP_DIR=/tmp/freetransform
USER node
EXPOSE 4000
CMD ["node", "src/app.js"]
