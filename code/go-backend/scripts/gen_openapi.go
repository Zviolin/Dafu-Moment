//go:build ignore

// 生成 api/openapi.yaml 的轻量脚本（不参与 go build）。
//
// 用法（在 go-backend/ 目录）：
//   go run scripts/gen_openapi.go
//
// 数据来源：internal/app/app.go 中的 mux.HandleFunc 注册表。这样接口文档与真实路由
// 始终同源；新增路由后重跑即可，不会出现「文档有、路由无」的漂移。
package main

import (
	"fmt"
	"os"
	"regexp"
	"sort"
	"strings"
)

var (
	routeRe = regexp.MustCompile(`mux\.HandleFunc\("([A-Z]+) (/api/[^"]*)"`)
	tagSet  = map[string]bool{}
)

// Route 一条注册路由
type Route struct {
	Method string
	Path   string
	Tag    string
	Auth   string // public / optional / bearer / admin
}

func tagOf(path string) string {
	trimmed := strings.TrimPrefix(path, "/api/")
	seg := strings.SplitN(trimmed, "/", 2)[0]
	if seg == "" {
		return "default"
	}
	return seg
}

func operationID(method, path string) string {
	clean := strings.ReplaceAll(path, "/api/", "")
	clean = strings.Trim(clean, "/")
	clean = strings.NewReplacer("/", "_", "{", "", "}", "", "-", "_", ".", "_").Replace(clean)
	return strings.ToLower(method) + "_" + clean
}

func detectAuth(segment string) string {
	if strings.Contains(segment, "adminReq(") {
		return "admin"
	}
	if strings.Contains(segment, "authReq(") || strings.Contains(segment, "write(") ||
		strings.Contains(segment, "RateLimit") && (strings.Contains(segment, "authReq(") || strings.Contains(segment, "write(")) {
		return "bearer"
	}
	if strings.Contains(segment, "AuthOptional") || strings.Contains(segment, "opt(") {
		return "optional"
	}
	return "public"
}

func main() {
	srcPath := "internal/app/app.go"
	buf, err := os.ReadFile(srcPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "读取 %s 失败: %v\n", srcPath, err)
		os.Exit(1)
	}
	src := string(buf)
	locs := routeRe.FindAllStringSubmatchIndex(src, -1)
	routes := make([]Route, 0, len(locs))
	for _, loc := range locs {
		method := src[loc[2]:loc[3]]
		path := src[loc[4]:loc[5]]
		end := loc[1] + 240
		if end > len(src) {
			end = len(src)
		}
		segment := src[loc[1]:end]
		r := Route{Method: method, Path: path, Tag: tagOf(path), Auth: detectAuth(segment)}
		tagSet[r.Tag] = true
		routes = append(routes, r)
	}
	sort.Slice(routes, func(i, j int) bool {
		if routes[i].Path == routes[j].Path {
			return routes[i].Method < routes[j].Method
		}
		return routes[i].Path < routes[j].Path
	})

	var b strings.Builder
	b.WriteString(`# 由 scripts/gen_openapi.go 从 internal/app/app.go 的路由注册表生成，请勿手工编辑。
# 重新生成：cd go-backend && go run scripts/gen_openapi.go
openapi: 3.0.3
info:
  title: 大福食刻 Go 后端 API
  version: 1.0.0
  description: |
    与 Node 版 ` + "`backend/src/routes/index.js`" + ` 逐条对齐的 201 条路由。
    成功响应统一为 ` + "`{code:0,msg:\"ok\",data}`" + `；失败为五位业务码（40001/40101/40301/40302/40401/40402/42901/50001/50301），
    错误响应 data 为空时省略该字段。
servers:
  - url: http://127.0.0.1:3001/api
    description: 本地 Go 后端（与 Node 版 3000 并存）
tags:
`)
	tags := make([]string, 0, len(tagSet))
	for t := range tagSet {
		tags = append(tags, t)
	}
	sort.Strings(tags)
	for _, t := range tags {
		fmt.Fprintf(&b, "  - name: %s\n", t)
	}
	b.WriteString("paths:\n")
	for _, r := range routes {
		pathItem := strings.ReplaceAll(r.Path, "/api", "")
		fmt.Fprintf(&b, "  %s:\n", pathItem)
		fmt.Fprintf(&b, "    %s:\n", strings.ToLower(r.Method))
		fmt.Fprintf(&b, "      tags: [%s]\n", r.Tag)
		fmt.Fprintf(&b, "      operationId: %s\n", operationID(r.Method, r.Path))
		fmt.Fprintf(&b, "      summary: %s %s\n", r.Method, pathItem)
		if params := pathParams(pathItem); len(params) > 0 {
			b.WriteString("      parameters:\n")
			for _, p := range params {
				fmt.Fprintf(&b, "        - name: %s\n          in: path\n          required: true\n          schema: { type: string }\n", p)
			}
		}
		switch r.Auth {
		case "admin":
			b.WriteString("      security:\n        - adminBearer: []\n")
			fmt.Fprintf(&b, "      x-permission: 管理员（role=1）\n")
		case "bearer":
			b.WriteString("      security:\n        - bearerAuth: []\n")
		case "optional":
			b.WriteString("      security:\n        - bearerAuth: []\n        - {}\n")
		}
		b.WriteString("      responses:\n")
		b.WriteString("        \"200\":\n          description: 成功\n          content:\n            application/json:\n              schema:\n                $ref: '#/components/schemas/Envelope'\n")
		for _, code := range []string{"400", "401", "403", "404", "409", "422", "429", "500"} {
			fmt.Fprintf(&b, "        \"%s\":\n          description: 业务错误\n          content:\n            application/json:\n              schema:\n                $ref: '#/components/schemas/ErrorEnvelope'\n", code)
		}
	}
	b.WriteString(`components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
      bearerFormat: JWT
    adminBearer:
      type: http
      scheme: bearer
      bearerFormat: JWT
      description: 管理员令牌（role=1）
  schemas:
    Envelope:
      type: object
      required: [code, msg]
      properties:
        code:
          type: integer
          example: 0
        msg:
          type: string
          example: ok
        data:
          description: 业务数据；不同接口结构不同
          nullable: true
    ErrorEnvelope:
      type: object
      required: [code, msg]
      properties:
        code:
          type: integer
          example: 40001
        msg:
          type: string
          example: 参数不合法
        data:
          description: 仅部分错误回带（如 409 重复打卡附带 checkinId）
          nullable: true
`)
	if err := os.MkdirAll("api", 0o755); err != nil {
		fmt.Fprintf(os.Stderr, "创建 api/ 失败: %v\n", err)
		os.Exit(1)
	}
	if err := os.WriteFile("api/openapi.yaml", []byte(b.String()), 0o644); err != nil {
		fmt.Fprintf(os.Stderr, "写入 api/openapi.yaml 失败: %v\n", err)
		os.Exit(1)
	}
	fmt.Printf("已生成 api/openapi.yaml（%d 条路由，%d 个分组）\n", len(routes), len(tags))
}

func pathParams(path string) []string {
	var out []string
	for {
		i := strings.Index(path, "{")
		if i < 0 {
			break
		}
		j := strings.Index(path[i:], "}")
		if j < 0 {
			break
		}
		out = append(out, path[i+1:i+j])
		path = path[i+j+1:]
	}
	return out
}