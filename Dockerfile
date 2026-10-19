FROM node:22.22.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json* tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm install --ignore-scripts && npm run build

FROM node:22.22.0-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 DATABASE_PATH=/data/mesa-viva.sqlite
WORKDIR /app
RUN groupadd --system mesa && useradd --system --gid mesa --home /app mesa && mkdir -p /data /assets /backups && chown -R mesa:mesa /app /data /assets /backups
COPY --from=build --chown=mesa:mesa /app/package.json /app/package-lock.json* ./
COPY --from=build --chown=mesa:mesa /app/node_modules ./node_modules
COPY --from=build --chown=mesa:mesa /app/apps/server/dist ./apps/server/dist
COPY --from=build --chown=mesa:mesa /app/dist ./dist
USER mesa
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","apps/server/dist/index.js"]
