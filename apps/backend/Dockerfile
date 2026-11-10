FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
RUN npm ci --workspace=@celsius/backend

COPY apps/backend apps/backend
WORKDIR /app/apps/backend
RUN npx nest build && chmod +x docker/setup.sh && chown -R node:node /app/apps/backend

USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
