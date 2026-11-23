# 大福食刻 Go 后端 · 多阶段构建（Docker 标准做法）
# 阶段一：编译（golang 官方镜像，带完整的构建工具链）
# 阶段二：运行（alpine 最小镜像，只放二进制，非 root 用户）

# ---------- 构建阶段 ----------
FROM golang:1.23-alpine AS build

# 国内构建建议走 goproxy.cn（Docker 构建时无外网代理时可用）
ENV GOPROXY=https://goproxy.cn,direct \
    CGO_ENABLED=0 \
    GOOS=linux

WORKDIR /src

# 先只拷贝依赖清单，利用层缓存（改代码不重下依赖）
COPY go.mod go.sum ./
RUN go mod download

# 再拷贝源码并编译
COPY . .
RUN go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

# ---------- 运行阶段 ----------
FROM alpine:3.20

# 时区数据（日志/时间戳按 Asia/Shanghai 输出）
RUN apk add --no-cache tzdata ca-certificates && \
    adduser -D -u 10001 -h /app app

WORKDIR /app

# 只拷贝编译产物（镜像体积 ~20MB）
COPY --from=build /out/server /usr/local/bin/server

USER app

ENV PORT=3001 \
    TZ=Asia/Shanghai

EXPOSE 3001

# 健康检查：跟随 PORT（默认 3001；compose 替换 Node 时 PORT=3000）
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
    CMD wget -q -O- "http://127.0.0.1:${PORT:-3001}/api/health" || exit 1

ENTRYPOINT ["/usr/local/bin/server"]