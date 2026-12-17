# The API for a real deployment: live Tesseract OCR (English and Bengali), no root, a health check
# that answers the same question the proxy asks.
#
# Why this file exists next to Dockerfile.api: the lab image installs no OCR on purpose (small and
# fast for a demo). The pilot image reads real requisition slips, so Tesseract and the Bengali
# traineddata are part of the image. If Tesseract is missing, slip_check.py degrades to "a human
# reads every slip"; here it must be present, so the build verifies it.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    TESSERACT_CMD=/usr/bin/tesseract \
    TZ=Asia/Dhaka

WORKDIR /app

# tesseract-ocr-ben is the Bengali traineddata: a Dhaka slip may print the patient's name in Bangla.
# libpq-dev/libpq5 are for psql (the migrate step) and any client build; postgresql-client gives psql.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      tesseract-ocr \
      tesseract-ocr-eng \
      tesseract-ocr-ben \
      libpq-dev \
      libpq5 \
      postgresql-client \
      libgl1 \
      libglib2.0-0 \
      tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && tesseract --version | head -1 \
 && tesseract --list-langs

COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# the migration files ship with the image, so a container can bring its own database up to date
COPY backend/ ./backend/
COPY db/ ./db/
COPY scripts/db_env.sh scripts/migrate.sh ./scripts/

# never root, and never a secret baked into a layer: every credential comes from the environment.
# Every directory a named volume is mounted over must exist here and be owned by the runtime user.
# A named volume mounted over a path the image does not have is created root:root, so the API (uid
# 10001) cannot write there:
#   uploads  slip photos                    -> root-owned volume means every upload answers 500
#   .vapid   the web-push signing key pair  -> notify.py writes the key at import, so the process
#                                             dies before uvicorn binds, and the container crash-loops
RUN useradd --create-home --uid 10001 bloodride \
 && mkdir -p /app/backend/uploads /app/backend/.vapid \
 && chown -R bloodride:bloodride /app
USER bloodride

ENV HOST=0.0.0.0 \
    PORT=8000 \
    PGHOST=db \
    PGPORT=5432 \
    ENVIRONMENT=production

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"

WORKDIR /app/backend
# migrate, then serve in the foreground: a container that starts against an unmigrated database is a trap
CMD ["sh", "-c", "bash /app/scripts/migrate.sh \"${POSTGRES_DB:-bloodride}\" && exec python run.py"]
