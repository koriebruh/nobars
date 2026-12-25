FROM nobar-gecko:local
USER root
COPY . /fixture/
RUN sed -i '/^const page *= *await context.newPage()/a await (await import("/fixture/route.mjs")).fixture(page)' /app/worker.mjs
USER node
