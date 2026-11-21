# 大福食刻 Go 后端 · 常用命令（Go 标准实践）
.PHONY: help build run test lint tidy verify smoke openapi docker compose compose-node clean

BINARY := bin/server

help: ## 显示帮助
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

build: ## 编译二进制到 bin/
	go build -trimpath -ldflags="-s -w" -o $(BINARY) ./cmd/server

run: ## 本地运行（默认 3001 端口）
	go run ./cmd/server

test: ## 跑单元测试
	go test -v -race ./...

lint: ## 静态检查（需先安装 golangci-lint）
	golangci-lint run ./...

verify: ## 格式 + 编译 + vet + 单元测试
	bash scripts/verify.sh

smoke: ## 对运行中的服务做只读冒烟测试（BASE_URL 可覆盖）
	bash test/smoke.sh

openapi: ## 从路由注册表重新生成 api/openapi.yaml
	go run scripts/gen_openapi.go

tidy: ## 整理依赖
	go mod tidy

docker: ## 单独构建 Go 后端镜像（dafu-backend-go）
	DOCKER_BUILDKIT=0 docker build -t dafu-backend-go:latest .

compose: ## 默认部署：Go 作为 backend（3000），前端不改
	DOCKER_BUILDKIT=0 docker compose -f ../docker-compose.yml up -d --build backend
	docker compose -f ../docker-compose.yml up -d --force-recreate frontend

compose-node: ## 回退 Node 后端（前端无需改动）
	docker compose -f ../docker-compose.yml -f ../docker-compose.node.yml up -d --build --force-recreate backend

clean: ## 清理产物
	rm -rf bin/