// Package service · 分类聚合与筛选项可用性。
package service

// Categories 品类聚合（首页分类导航）：有在售菜品的窗口品类 + 菜品数
func (s *ContentService) Categories() ([]map[string]interface{}, error) {
	rows, err := s.db.Query(
		`SELECT s.category AS name, COUNT(*) AS count
         FROM station s
         JOIN dish d ON d.station_id = s.id AND d.status = 0
         WHERE s.status < 2 AND s.category <> ''
         GROUP BY s.category ORDER BY count DESC, name`)
	if err != nil {
		return nil, err
	}
	out := make([]map[string]interface{}, 0, len(rows))
	for _, r := range rows {
		out = append(out, map[string]interface{}{
			"name":  asString(r["name"]),
			"count": asInt(r["count"]),
		})
	}
	return out, nil
}

// FilterOptions 筛选项可用性：只展示有数据的选项，避免「选了必空」
func (s *ContentService) FilterOptions() (map[string]interface{}, error) {
	base := `FROM dish d
        JOIN station s ON s.id = d.station_id AND s.status < 2
        JOIN canteen c ON c.id = s.canteen_id AND c.enabled = 1
        WHERE d.status = 0`

	typeRows, err := s.db.Query("SELECT c.type, COUNT(*) cnt " + base + " GROUP BY c.type ORDER BY c.type")
	if err != nil {
		return nil, err
	}
	statusRows, err := s.db.Query("SELECT s.status, COUNT(*) cnt " + base + " GROUP BY s.status")
	if err != nil {
		return nil, err
	}
	recRow, err := s.db.QueryOne("SELECT COUNT(*) cnt " + base + " AND d.is_recommended = 1")
	if err != nil {
		return nil, err
	}
	rating4, err := s.db.QueryOne(
		`SELECT COUNT(*) cnt FROM review_summary sm
         JOIN dish d ON d.id = sm.subject_id
         JOIN station s ON s.id = d.station_id AND s.status < 2
         JOIN canteen c ON c.id = s.canteen_id AND c.enabled = 1
         WHERE sm.subject_type = 0 AND d.status = 0 AND sm.review_count >= 3 AND sm.rating_avg >= 4`)
	if err != nil {
		return nil, err
	}
	rating45, err := s.db.QueryOne(
		`SELECT COUNT(*) cnt FROM review_summary sm
         JOIN dish d ON d.id = sm.subject_id
         JOIN station s ON s.id = d.station_id AND s.status < 2
         JOIN canteen c ON c.id = s.canteen_id AND c.enabled = 1
         WHERE sm.subject_type = 0 AND d.status = 0 AND sm.review_count >= 3 AND sm.rating_avg >= 4.5`)
	if err != nil {
		return nil, err
	}

	types := make([]map[string]interface{}, 0, len(typeRows))
	for _, r := range typeRows {
		types = append(types, map[string]interface{}{
			"type":  asInt(r["type"]),
			"count": asInt(r["cnt"]),
		})
	}
	statusOf := func(v int) int {
		for _, r := range statusRows {
			if asInt(r["status"]) == v {
				return asInt(r["cnt"])
			}
		}
		return 0
	}
	cats, err := s.Categories()
	if err != nil {
		return nil, err
	}

	return map[string]interface{}{
		"canteenTypes": types,
		"business": map[string]interface{}{
			"open":   statusOf(0),
			"closed": statusOf(1),
		},
		"recommended": asInt(recRow["cnt"]),
		"ratings": []map[string]interface{}{
			{"min": 4, "count": asInt(rating4["cnt"])},
			{"min": 4.5, "count": asInt(rating45["cnt"])},
		},
		"categories": cats,
	}, nil
}
