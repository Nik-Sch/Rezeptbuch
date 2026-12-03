FROM node:24-alpine AS client-build
WORKDIR /usr/src/app
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client ./
# no .git in the build context, so the version comes in as an argument
ARG APP_VERSION=unknown
RUN APP_VERSION=$APP_VERSION npm run build

FROM node:24-alpine AS server-build
WORKDIR /usr/src/app
COPY server/package.json server/package-lock.json ./
RUN npm ci
COPY server ./
RUN npm run build

FROM node:24-alpine
WORKDIR /usr/src/app
ENV NODE_ENV=production
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=server-build /usr/src/app/build ./build
COPY --from=client-build /usr/src/app/dist ./static
CMD ["npm", "run", "start"]
