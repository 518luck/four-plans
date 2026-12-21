FROM cloudflare/sandbox:1.0.3 AS tools
FROM node:22-bookworm-slim AS office
WORKDIR /opt/office
RUN --mount=type=cache,target=/root/.npm \
    npm install --no-audit --no-fund --omit=dev \
    docx@9.5.1 pptxgenjs@4.0.1 jszip@3.10.1 \
    react@19.2.4 react-dom@19.2.4 react-icons@5.5.0 sharp@0.34.5

FROM python:3.12-slim-bookworm
# Keep the large system layer independent of both language package managers.
# Debian's -nogui Calc crashes with the official recalc.py Basic macro.
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium-headless-shell poppler-utils fonts-noto-cjk \
    libreoffice-writer libreoffice-impress libreoffice-calc \
    fonts-liberation2 fonts-crosextra-carlito pandoc zip unzip qpdf libstdc++6 \
    && rm -rf /var/lib/apt/lists/*
RUN --mount=type=cache,target=/root/.cache/pip \
    python -m pip install --no-compile --only-binary=:all: \
    python-docx==1.2.0 python-pptx==1.0.2 openpyxl==3.1.5 \
    XlsxWriter==3.3.7 Pillow==13.0.0 \
    defusedxml==0.7.1 lxml==6.0.2 pandas==2.3.3 'markitdown[xlsx]==0.1.4'
RUN --mount=type=cache,target=/root/.cache/pip \
    python -m pip install --no-compile --only-binary=:all: \
    pypdf==6.12.1 pdfplumber==0.11.9 pdf2image==1.17.0 reportlab==4.4.5 \
    && python -m pip check
COPY --link --from=office /usr/local/bin/node /usr/local/bin/node
COPY --link --from=office /opt/office/node_modules /opt/office/node_modules
COPY --link --from=tools /usr/local/bin/sandbox-shim /usr/local/bin/sandbox-shim
ENV NODE_PATH=/opt/office/node_modules
WORKDIR /workspace
CMD ["sleep", "infinity"]
