FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app/intelligence/hermes
WORKDIR /app

COPY intelligence/hermes/requirements.txt /app/intelligence/hermes/requirements.txt
RUN pip install --no-cache-dir -r /app/intelligence/hermes/requirements.txt

# Keep the repository's intelligence/ directory layout inside the image.
# postgres_store.py resolves ../jobs/migrations relative to its source file.
COPY intelligence/hermes/hermes /app/intelligence/hermes/hermes
COPY intelligence/hermes/skills /app/intelligence/hermes/skills
COPY intelligence/jobs/migrations /app/intelligence/jobs/migrations

EXPOSE 8100 8765
CMD ["uvicorn", "hermes.server:app", "--host", "0.0.0.0", "--port", "8100"]
