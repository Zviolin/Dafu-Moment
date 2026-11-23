# -*- coding: utf-8 -*-
"""构建期封面素材生成：按 dish-image-map.json 的对象键布局生成 backend/assets/covers/。

背景：.gitignore 忽略 backend/assets/（运行期产物），但镜像构建需要
seed-media.js 的内置封面目录（Dockerfile `COPY assets ./assets`）。
克隆仓库后、docker compose build 前，先跑本脚本补齐封面。

用法（仓库根或 code/ 下均可）：
    python code/backend/src/tools/build-cover-assets.py
对象键 = cover/YYYYMM/<sha256 前 16 位>.<ext>（内容哈希确定性键，可重复执行）。
图片来源：code/frontend/public/assets/dish-images/（150 张真实菜品图，随前端分发）。

注：早期版本从「仓库根 assets/dish-images/」读图，该目录现已只保留
映射表与来源说明（图片本体已迁入 code/frontend/public/assets/dish-images/）。
本脚本按下面的 SRC_CANDIDATES 依次探测，用第一个存在的目录。
"""
import hashlib, json, os, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CODE = os.path.abspath(os.path.join(HERE, "..", "..", ".."))          # code/
REPO = os.path.abspath(os.path.join(CODE, ".."))                       # 仓库根
MAP = os.path.join(CODE, "backend", "src", "seed", "dish-image-map.json")
MEDIA = os.path.join(CODE, "backend", "assets", "covers")

# 源图目录候选（按优先级）：前端 public 是当前真实存放位置，
# 仓库根 assets/ 是历史位置（若有人手动补图仍兼容）
SRC_CANDIDATES = [
    os.path.join(CODE, "frontend", "public", "assets", "dish-images"),
    os.path.join(REPO, "assets", "dish-images"),
]


def pick_src():
    """返回第一个存在的源图目录，都不存在则返回首选路径（由主流程报缺失）"""
    for p in SRC_CANDIDATES:
        if os.path.isdir(p):
            return p
    return SRC_CANDIDATES[0]


SRC = pick_src()

def main():
    m = json.load(open(MAP, encoding="utf-8"))
    seen, ok, miss, bad = set(), 0, [], 0
    for d in m["dishes"]:
        f, key = d["file"], d["object_key"]
        if key in seen:
            continue
        seen.add(key)
        src = os.path.join(SRC, f)
        if not os.path.isfile(src):
            miss.append(f)
            continue
        data = open(src, "rb").read()
        h = hashlib.sha256(data).hexdigest()[:16]
        if key.rsplit("/", 1)[-1].split(".")[0] != h:
            bad += 1
            print("HASH MISMATCH:", f, key, h)
            continue
        dst = os.path.join(MEDIA, *key.split("/"))
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if not os.path.exists(dst):
            shutil.copy2(src, dst)
        ok += 1
    print(f"unique keys: {len(seen)}, ready: {ok}, missing source: {len(miss)}, mismatch: {bad}")
    if miss:
        print("MISS:", miss)
    return 1 if (miss or bad) else 0

if __name__ == "__main__":
    sys.exit(main())
