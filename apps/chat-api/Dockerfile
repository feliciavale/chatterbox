FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
# npm ci installs exactly what package-lock.json lists
RUN npm ci --omit=dev

FROM node:22-alpine AS runtime
# Bring every Alpine package up to date. The pipeline rebuilds this stage without its cache
# (no-cache-filters: runtime), so every build gets the latest security fixes.
# npm, yarn and corepack are only needed to install packages. Removing them from the
# final image makes it smaller and leaves fewer packages that could have security issues.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-v*
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD node -e "fetch('http://localhost:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/index.js"]
