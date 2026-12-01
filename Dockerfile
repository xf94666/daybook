FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server.js store.js index.html ./
ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/data
EXPOSE 3000
CMD ["node", "server.js"]
