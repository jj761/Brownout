# Placeholder. The real multi-stage production image is written in M8
# (pnpm build -> node:24-slim runtime with apps/api/dist + apps/web/dist; migrate, then serve).
FROM node:24-slim
WORKDIR /app
CMD ["node", "-e", "console.log('Brownout image is built in M8')"]
