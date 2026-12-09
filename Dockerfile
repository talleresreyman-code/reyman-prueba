# Alpine fijada en 3.22: desde la 3.23 ya no existe postgresql16-client (pg_dump igual a la base de datos, Postgres 16)
FROM node:22-alpine3.22
WORKDIR /app
ENV NODE_ENV=production
# pg_dump para la copia de seguridad que n8n guarda fuera del VPS (/api/ingest/copia)
RUN apk add --no-cache postgresql16-client ffmpeg
# Chromium para los PDF del libro de mantenimiento (HTML → PDF con el diseño Reyman)
RUN apk add --no-cache chromium font-noto-emoji font-noto
# Ghostscript: documentos al cliente en PDF/A (archivo legal, 6 años)
RUN apk add --no-cache ghostscript
ENV CHROMIUM_PATH=/usr/bin/chromium-browser
# Fotos y vídeos de las OT (volumen reyman-medios)
ENV MEDIOS_DIR=/data/medios
RUN mkdir -p /data/medios && chown node:node /data/medios
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server ./server
COPY web ./web
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server/index.js"]
