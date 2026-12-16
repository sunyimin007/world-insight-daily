#!/usr/bin/env python3
"""合并抓取数据、总结与人物信息，生成网页使用的 site/data.json。"""
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ITEMS = ROOT / "data" / "items.json"
SUMS = ROOT / "data" / "summaries.json"
PEOPLE = ROOT / "config" / "people.json"
OUT = ROOT / "site" / "data.json"

ORIGINAL_LIMIT = 12000


def score(m):
    """统一的影响力分：播放 + 点赞/评论/转发加权，取对数便于跨平台比较。"""
    raw = (m.get("views") or 0) + 30 * (m.get("likes") or 0) + 60 * (m.get("comments") or 0) + 80 * (m.get("shares") or 0)
    return round(math.log10(raw + 1), 2) if raw else None


def main():
    people = json.loads(PEOPLE.read_text())["people"]
    data = json.loads(ITEMS.read_text()) if ITEMS.exists() else {"items": [], "updated": None, "status": {}}
    sums = json.loads(SUMS.read_text()) if SUMS.exists() else {}

    items = []
    for it in data["items"]:
        m = it.get("metrics", {})
        orig = it.get("transcript") or it.get("original") or ""
        items.append({
            "id": it["id"], "person": it["person"], "url": it["url"], "platform": it["platform"],
            "kind": it.get("kind"), "title": it["title"], "author": it.get("author"),
            "published": it["published"], "thumb": it.get("thumb"), "audio": it.get("audio"),
            "duration": it.get("duration"),
            "original_type": "字幕" if it.get("transcript") else ("简介" if it["platform"] == "youtube" else "原文"),
            "original": orig[:ORIGINAL_LIMIT], "original_truncated": len(orig) > ORIGINAL_LIMIT,
            "metrics": m, "metrics_updated": it.get("metrics_updated"), "score": score(m),
            "summary": sums.get(it["id"]),
        })

    # 热度分档：按全部有分数的条目做百分位
    scored = sorted(x["score"] for x in items if x["score"] is not None)
    for x in items:
        if x["score"] is None or not scored:
            x["heat"] = None
            continue
        pct = sum(1 for s in scored if s <= x["score"]) / len(scored)
        x["heat"] = 3 if pct >= 0.8 else 2 if pct >= 0.4 else 1

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "updated": data.get("updated"), "status": data.get("status", {}),
        "people": [{k: p[k] for k in ("id", "name", "title", "topics", "why")} for p in people],
        "items": items,
    }, ensure_ascii=False))
    print(f"site/data.json: {len(items)} 条，已总结 {sum(1 for x in items if x['summary'])} 条")


if __name__ == "__main__":
    main()
