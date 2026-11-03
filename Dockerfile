FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# pg_dump para la copia de seguridad que n8n guarda fuera del VPS (/api/ingest/copia)
RUN apk add --no-cache postgresql16-client ffmpeg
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
