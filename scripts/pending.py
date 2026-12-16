#!/usr/bin/env python3
"""列出还没有中文总结的条目，供 Claude 定时任务逐条阅读并写总结。
用法：python scripts/pending.py [最多条数]  -> 输出 JSON 到 stdout（每条内容截断到 15000 字）
"""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
items = json.loads((ROOT / "data/items.json").read_text())["items"]
sums_path = ROOT / "data/summaries.json"
sums = json.loads(sums_path.read_text()) if sums_path.exists() else {}
people = {p["id"]: p for p in json.loads((ROOT / "config/people.json").read_text())["people"]}
n = int(sys.argv[1]) if len(sys.argv) > 1 else 40
out = []
for it in items:
    if it["id"] in sums:
        continue
    body = it.get("transcript") or it.get("original") or ""
    out.append({"id": it["id"], "person": people[it["person"]]["name"], "title": it["title"],
                "published": it["published"], "content_type": "字幕" if it.get("transcript") else "简介/正文",
                "content": body[:15000]})
    if len(out) >= n:
        break
print(json.dumps(out, ensure_ascii=False, indent=1))
print(f"# 待总结 {len(out)} 条", file=sys.stderr)
