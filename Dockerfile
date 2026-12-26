# Container for the Tropira Travel API (works on Hugging Face Spaces, Fly, Cloud Run...).
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
ENV PUBLIC_MODE=1 \
    ALLOWED_ORIGINS=https://khalidfathyfl.github.io \
    PORT=7860
EXPOSE 7860
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
