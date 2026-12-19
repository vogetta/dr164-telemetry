FROM node:20-alpine AS build
WORKDIR /build
COPY frontend/ ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund && npm run build
RUN ls -la /build/dist/ && echo "Build OK: $(ls /build/dist/assets/ | wc -l) assets"

FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.js tcpServer.js modbusPoller.js registerMap.js logBuffer.js      mqttClient.js reportBuilder.js reportXlsx.js reportPdf.js reportEmail.js recalcularHorimetro.js create-admin.js demoSimulator.js ./
# O logo fica em frontend/logo.jpg; o build do Vite só o leva para dist/assets
# com hash no nome, e os relatórios PDF/Excel o carregam pelo caminho original.
COPY frontend/logo.jpg ./frontend/logo.jpg
COPY --from=build /build/dist/ ./frontend/dist/
EXPOSE 5020 3001
CMD ["node", "server.js"]
