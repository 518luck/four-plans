FROM cloudflare/sandbox:1.0.3 AS tools
FROM python:3.12-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium-headless-shell poppler-utils fonts-noto-cjk \
    libreoffice-writer-nogui libreoffice-impress-nogui libreoffice-calc-nogui \
    fonts-liberation2 fonts-crosextra-carlito \
    && rm -rf /var/lib/apt/lists/*
RUN python -m pip install --no-cache-dir --only-binary=:all: \
    python-docx==1.2.0 python-pptx==1.0.2 openpyxl==3.1.5 \
    XlsxWriter==3.3.7 Pillow==13.0.0
COPY --from=tools /usr/local/bin/sandbox-shim /usr/local/bin/sandbox-shim
WORKDIR /workspace
CMD ["sleep", "infinity"]
