# Serves the committed web app (web/) with the same small Node server as npm run demo.
FROM node:22-alpine
WORKDIR /app
COPY tools/serve-web.mjs tools/serve-web.mjs
COPY web web
ENV ARIADNE_DEMO_HOST=0.0.0.0 ARIADNE_DEMO_PORT=8080 NODE_ENV=production
EXPOSE 8080
USER node
CMD ["node", "tools/serve-web.mjs"]
