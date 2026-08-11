FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
COPY client/package.json client/package.json
COPY server/package.json server/package.json
COPY shared/package.json shared/package.json
RUN npm install
COPY . .
RUN npm run build

FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/shared/dist ./shared/dist
COPY --from=build /app/shared/package.json ./shared/package.json
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/package.json ./server/package.json
# Not covered by the dist copies above: tsc emits only compiled TS, so without this
# the preset gallery is silently empty in the container while working in dev.
COPY --from=build /app/server/presets ./server/presets
COPY --from=build /app/client/dist ./client/dist
EXPOSE 8787
CMD ["node", "server/dist/index.js"]
