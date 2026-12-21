# Build context: server/ (see docker-compose.yml)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app/server

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

RUN useradd --create-home --uid 1000 app && mkdir -p uploads && chown app:app uploads
USER app

EXPOSE 3000
# Apply migrations, seed an empty database, then serve the API.
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py seed && exec gunicorn config.wsgi:application --bind 0.0.0.0:${PORT:-3000} --workers 3 --access-logfile -"]
