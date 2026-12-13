FROM node:24-bookworm-slim
WORKDIR /opt/quinternion
RUN mkdir -p /var/lib/quinternion && chown node:node /var/lib/quinternion
COPY *.mjs admin.html admin.css admin.js version.json language.txt update-public.hex ./
COPY type/ ./type/
ENV QUINTERNION_CONTAINER=1
USER node
EXPOSE 8787
CMD ["node","start.mjs"]
