// Package response 统一响应信封与业务异常，与 Node 版 api-error.js 完全一致。
//
// 响应体：{code, msg, data}
//   - 成功 code = 0
//   - 失败 code 为五位业务码，HTTP 状态码保持语义对应
//
// 业务码对照（03-详细设计 §5.9）：
//
//	40001 参数 / 40101 未登录 / 40301 无权 / 40302 封禁禁言 /
//	40401 不存在 / 40402 重复 / 42901 频控 / 50001 内部 / 50301 服务暂不可用
package response

import (
	"encoding/json"
	"net/http"
	"strings"
)

// Envelope 统一响应信封（成功响应始终带 data，可为 null）
type Envelope struct {
	Code int         `json:"code"`
	Msg  string      `json:"msg"`
	Data interface{} `json:"data"`
}

// errorEnvelope 错误响应信封：与 Node 的 error.js 一致 —— data 为空时不输出该字段
type errorEnvelope struct {
	Code int         `json:"code"`
	Msg  string      `json:"msg"`
	Data interface{} `json:"data,omitempty"`
}

// APIError 业务异常：携带 HTTP 状态码与五位业务码
type APIError struct {
	HTTPStatus int
	Msg        string
	BizCode    int
	Data       interface{}
}

func (e *APIError) Error() string { return e.Msg }

// 业务异常快捷工厂（与 Node 的 err.xxx 一一对应）
func Invalid(msg string) *APIError {
	if msg == "" {
		msg = "参数不合法"
	}
	return &APIError{422, msg, 40001, nil}
}
func Unauthorized(msg string) *APIError {
	if msg == "" {
		msg = "请先登录"
	}
	return &APIError{401, msg, 40101, nil}
}
func Forbidden(msg string) *APIError {
	if msg == "" {
		msg = "无权操作"
	}
	return &APIError{403, msg, 40301, nil}
}
func Banned(msg string) *APIError {
	if msg == "" {
		msg = "账号当前状态不可进行该操作"
	}
	return &APIError{403, msg, 40302, nil}
}
func NotFound(msg string) *APIError {
	if msg == "" {
		msg = "内容不存在"
	}
	return &APIError{404, msg, 40401, nil}
}
func Conflict(msg string, data interface{}) *APIError {
	if msg == "" {
		msg = "操作冲突"
	}
	return &APIError{409, msg, 40402, data}
}
func TooMany(msg string) *APIError {
	if msg == "" {
		msg = "手速太快啦，休息一下"
	}
	return &APIError{429, msg, 42901, nil}
}
func Unavailable(msg string) *APIError {
	if msg == "" {
		msg = "服务暂不可用，请稍后再试"
	}
	return &APIError{503, msg, 50301, nil}
}

// ImageTooLarge 上传超限（与 Node error.js 的 LIMIT_FILE_SIZE 分支一致：413 + 40001）
func ImageTooLarge() *APIError {
	return &APIError{413, "图片不能超过5MB", 40001, nil}
}

// WriteJSON 写出 JSON 响应。
// 用 json.Marshal 而非 json.Encoder —— Encoder 会在末尾追加换行符，
// 与 Node 的 res.json() 输出差 1 字节，逐字节对比时会误判。
func WriteJSON(w http.ResponseWriter, status int, body interface{}) {
	buf, err := json.Marshal(body)
	if err != nil {
		http.Error(w, `{"code":50001,"msg":"响应序列化失败"}`, http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(buf)
}

// OK 成功响应 {code:0, msg:"ok", data}
func OK(w http.ResponseWriter, data interface{}) {
	WriteJSON(w, http.StatusOK, Envelope{Code: 0, Msg: "ok", Data: data})
}

// Fail 根据异常类型写出错误响应（与 Node error.js 同口径：data 为空时不输出）
func Fail(w http.ResponseWriter, err error) {
	if ae, isAPI := err.(*APIError); isAPI {
		WriteJSON(w, ae.HTTPStatus, errorEnvelope{Code: ae.BizCode, Msg: ae.Msg, Data: ae.Data})
		return
	}
	if isDuplicateKey(err) {
		WriteJSON(w, http.StatusConflict, errorEnvelope{Code: 40402, Msg: "重复操作：该记录已存在"})
		return
	}
	WriteJSON(w, http.StatusInternalServerError, errorEnvelope{Code: 50001, Msg: "服务器开小差了，请稍后重试"})
}

func isDuplicateKey(err error) bool {
	if err == nil {
		return false
	}
	s := err.Error()
	return strings.Contains(s, "Error 1062") || strings.Contains(s, "Duplicate entry")
}
