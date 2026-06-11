FROM python:3.11-slim

# Install system dependencies for OCR
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY . .

# Create non-root user
RUN adduser --disabled-password --gecos '' appuser

# Create necessary directories with correct ownership
RUN mkdir -p uploads models && chown -R appuser:appuser /app

USER appuser

# Expose port
EXPOSE 8000

# Liveness probe against the DB/Redis-free endpoint. curl is not installed
# in this image, so use the Python stdlib. Compose-level healthchecks
# (e.g. for celery workers, which don't serve HTTP) override this.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=5 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health/live', timeout=5)"]

# Run server (start.sh runs combined celery+uvicorn when RENDER=true)
CMD ["bash", "start.sh"]
