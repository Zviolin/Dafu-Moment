# 大福食刻 · 自动抠图微服务（rembg U2Net / BiRefNet）
# 构建：docker build -t dafu-matting ./matting
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    U2NET_HOME=/models

WORKDIR /app

# OpenCV 运行时依赖（libGL / glib / libgomp）
RUN apt-get update && \
    apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 && \
    rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY main.py ./

EXPOSE 8000

HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=20 \
    CMD python -c "import urllib.request;urllib.request.urlopen('http://localhost:8000/health', timeout=3)" || exit 1

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]