FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
# npm ci installs exactly what package-lock.json lists
RUN npm ci
COPY . .
RUN npm run build

# NGINX's official image that runs as a normal user (not root) and listens on 8080
FROM nginxinc/nginx-unprivileged:1.30-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
