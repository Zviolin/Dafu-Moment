package response

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// decode 把响应体解析为 map
func decode(t *testing.T, rec *httptest.ResponseRecorder) map[string]interface{} {
	t.Helper()
	var out map[string]interface{}
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("响应不是合法 JSON: %v (%s)", err, rec.Body.String())
	}
	return out
}

func TestOKEnvelope(t *testing.T) {
	rec := httptest.NewRecorder()
	OK(rec, map[string]interface{}{"status": "up"})
	if rec.Code != http.StatusOK {
		t.Fatalf("HTTP=%d want 200", rec.Code)
	}
	if ct := rec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		t.Fatalf("Content-Type=%q", ct)
	}
	body := decode(t, rec)
	if body["code"].(float64) != 0 || body["msg"] != "ok" {
		t.Fatalf("信封异常: %v", body)
	}
	data, ok := body["data"].(map[string]interface{})
	if !ok || data["status"] != "up" {
		t.Fatalf("data 异常: %v", body["data"])
	}
}

func TestOKNoTrailingNewline(t *testing.T) {
	rec := httptest.NewRecorder()
	OK(rec, nil)
	if strings.HasSuffix(rec.Body.String(), "\n") {
		t.Fatalf("响应体不应带尾随换行（与 Node res.json 逐字节对齐）: %q", rec.Body.String())
	}
}

func TestOKNilDataStillPresent(t *testing.T) {
	rec := httptest.NewRecorder()
	OK(rec, nil)
	body := decode(t, rec)
	if _, exists := body["data"]; !exists {
		t.Fatalf("成功响应应始终带 data 字段（可为 null）: %v", body)
	}
}

func TestFailAPIErrorCodes(t *testing.T) {
	cases := []struct {
		name       string
		err        *APIError
		wantHTTP   int
		wantBiz    int
		wantMsgKey string
	}{
		{"invalid", Invalid(""), 422, 40001, "参数不合法"},
		{"invalid custom", Invalid("bad id"), 422, 40001, "bad id"},
		{"unauthorized", Unauthorized(""), 401, 40101, "请先登录"},
		{"forbidden", Forbidden(""), 403, 40301, "无权操作"},
		{"banned", Banned(""), 403, 40302, "账号当前状态不可进行该操作"},
		{"notfound", NotFound(""), 404, 40401, "内容不存在"},
		{"conflict", Conflict("", nil), 409, 40402, "操作冲突"},
		{"toomany", TooMany(""), 429, 42901, "手速太快啦，休息一下"},
		{"unavailable", Unavailable(""), 503, 50301, "服务暂不可用，请稍后再试"},
		{"image too large", ImageTooLarge(), 413, 40001, "图片不能超过5MB"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			rec := httptest.NewRecorder()
			Fail(rec, c.err)
			if rec.Code != c.wantHTTP {
				t.Fatalf("HTTP=%d want %d", rec.Code, c.wantHTTP)
			}
			body := decode(t, rec)
			if int(body["code"].(float64)) != c.wantBiz {
				t.Fatalf("code=%v want %d", body["code"], c.wantBiz)
			}
			if body["msg"] != c.wantMsgKey {
				t.Fatalf("msg=%q want %q", body["msg"], c.wantMsgKey)
			}
			if _, has := body["data"]; has {
				t.Fatalf("错误信封 data 为空时不应输出该字段: %v", body)
			}
		})
	}
}

func TestFailConflictCarriesData(t *testing.T) {
	rec := httptest.NewRecorder()
	Fail(rec, Conflict("已存在", map[string]interface{}{"id": 7}))
	body := decode(t, rec)
	data, ok := body["data"].(map[string]interface{})
	if !ok || data["id"].(float64) != 7 {
		t.Fatalf("Conflict 的 data 未透传: %v", body)
	}
}

func TestFailDuplicateKeyMapsTo409(t *testing.T) {
	for _, msg := range []string{"Error 1062 (23000): Duplicate entry 'x' for key 'uk'", "Duplicate entry 'y'"} {
		rec := httptest.NewRecorder()
		Fail(rec, errors.New(msg))
		if rec.Code != http.StatusConflict {
			t.Fatalf("%q → HTTP=%d want 409", msg, rec.Code)
		}
		body := decode(t, rec)
		if int(body["code"].(float64)) != 40402 {
			t.Fatalf("重复键业务码=%v want 40402", body["code"])
		}
	}
}

func TestFailUnknownErrorMapsTo500(t *testing.T) {
	rec := httptest.NewRecorder()
	Fail(rec, errors.New("boom: connection refused"))
	body := decode(t, rec)
	if rec.Code != http.StatusInternalServerError || int(body["code"].(float64)) != 50001 {
		t.Fatalf("未知错误应 500/50001，实际 %d %v", rec.Code, body)
	}
	if strings.Contains(body["msg"].(string), "boom") {
		t.Fatalf("不应把内部错误信息暴露给客户端: %v", body["msg"])
	}
}

func TestAPIErrorImplementsError(t *testing.T) {
	var err error = NotFound("x")
	if err.Error() != "x" {
		t.Fatalf("Error()=%q", err.Error())
	}
}
