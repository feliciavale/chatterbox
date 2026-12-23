FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
# npm ci installs exactly what package-lock.json lists
RUN npm ci
COPY . .
RUN npm run build

# nginx from Alpine's own package repository, with every package brought up to date.
# The pipeline rebuilds this stage without its cache (no-cache-filters: runtime), so every
# build gets the latest security fixes.
FROM alpine:3.25 AS runtime
RUN apk upgrade --no-cache && apk add --no-cache nginx
COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist /usr/share/nginx/html
# Run as the unprivileged user that the nginx package creates
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
CMD ["nginx", "-e", "/dev/stderr", "-g", "daemon off;"]
