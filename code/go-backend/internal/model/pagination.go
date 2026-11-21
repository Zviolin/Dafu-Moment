// Package model 共享请求/响应结构体。
//
// 契约说明：本项目接口字段名与 Node 版逐字对齐，业务实体字段差异较大且存在
// 可选表降级，因此 handler/service 层统一使用 map[string]interface{} 承载动态行；
// 这里只收敛「分页」这类跨模块稳定、形状固定的结构。
package model

// PageQuery 分页入参（page ≥ 1，size 落在 [1, max]）
type PageQuery struct {
	Page int
	Size int
}

// NewPageQuery 归一化分页参数：page 缺省/非法 → 1，size 缺省 → def，上限 max
func NewPageQuery(page, size, def, max int) PageQuery {
	if page < 1 {
		page = 1
	}
	if size < 1 {
		size = def
	}
	if max > 0 && size > max {
		size = max
	}
	return PageQuery{Page: page, Size: size}
}

// Offset 当前页偏移量
func (q PageQuery) Offset() int { return (q.Page - 1) * q.Size }

// PageResult 分页响应四键（与 Node 版 {list,total,page,size} 一致）
type PageResult struct {
	List  interface{} `json:"list"`
	Total int         `json:"total"`
	Page  int         `json:"page"`
	Size  int         `json:"size"`
}

// NewPageResult 组装分页响应
func NewPageResult(list interface{}, total int, q PageQuery) PageResult {
	return PageResult{List: list, Total: total, Page: q.Page, Size: q.Size}
}
