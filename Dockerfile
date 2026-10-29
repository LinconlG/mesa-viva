FROM node:22.22.3-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json* tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --ignore-scripts && npm run build

FROM node:22.22.3-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 DATABASE_PATH=/data/mesa-viva.sqlite
WORKDIR /app
RUN groupadd --system mesa && useradd --system --gid mesa --home /app mesa && mkdir -p /data /assets /backups && chown -R mesa:mesa /app /data /assets /backups
COPY --from=build --chown=mesa:mesa /app/package.json /app/package-lock.json* ./
COPY --from=build --chown=mesa:mesa /app/node_modules ./node_modules
COPY --from=build --chown=mesa:mesa /app/apps/server/dist ./apps/server/dist
COPY --from=build --chown=mesa:mesa /app/dist ./dist
# Workspace links in node_modules point here. Native TS stripping resolves
# their source outside node_modules; omitting these files breaks server imports.
COPY --from=build --chown=mesa:mesa /app/packages/domain/package.json ./packages/domain/package.json
COPY --from=build --chown=mesa:mesa /app/packages/domain/src ./packages/domain/src
COPY --from=build --chown=mesa:mesa /app/packages/protocol/package.json ./packages/protocol/package.json
COPY --from=build --chown=mesa:mesa /app/packages/protocol/src ./packages/protocol/src
USER mesa
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","apps/server/dist/index.js"]
