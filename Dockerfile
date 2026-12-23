# Two images from one file: "api" (the API, and the course builder with another command) and
# "web" (Caddy serving both websites). deploy/compose.yml builds and runs them.

FROM node:24-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/dashboard/package.json apps/dashboard/
COPY apps/student/package.json apps/student/
COPY packages/course-generator/package.json packages/course-generator/
COPY packages/lesson-player/package.json packages/lesson-player/

FROM manifests AS build
RUN npm ci --no-audit --no-fund
COPY apps apps
COPY packages packages
RUN npm run build

FROM manifests AS api-deps
RUN npm ci --no-audit --no-fund --omit=dev -w @learning-engine/api

FROM node:24-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-deps /app ./
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/packages/course-generator/dist packages/course-generator/dist
WORKDIR /app/apps/api
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/student/dist /srv/student
COPY --from=build /app/apps/dashboard/dist /srv/dashboard
