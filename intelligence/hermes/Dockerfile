FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PYTHONPATH=/app
WORKDIR /app
COPY intelligence/hermes/requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt
COPY intelligence/hermes/hermes /app/hermes
COPY intelligence/hermes/skills /app/skills
EXPOSE 8100 8765
CMD ["uvicorn", "hermes.server:app", "--host", "0.0.0.0", "--port", "8100"]
