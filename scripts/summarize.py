#!/usr/bin/env python3
"""为 data/items.json 中还没有中文总结的条目生成总结，写入 data/summaries.json。

需要环境变量 ANTHROPIC_API_KEY；没有时直接跳过（页面会显示原文，等待补总结）。
也可以由 Claude 定时任务直接往 data/summaries.json 写入相同结构的总结。
"""
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ITEMS = ROOT / "data" / "items.json"
SUMS = ROOT / "data" / "summaries.json"
PEOPLE = ROOT / "config" / "people.json"

MODEL = os.environ.get("SUMMARY_MODEL", "claude-opus-5-5")
EFFORT = os.environ.get("SUMMARY_EFFORT", "low")
MAX_PER_RUN = int(os.environ.get("SUMMARY_MAX", "40"))

SYSTEM = """你是一位为中国企业 CEO 做每日学习简报的研究助理。读者关注：科技未来、中美经济、人工智能、资本市场。
请阅读给出的内容（可能是视频字幕、视频简介、播客节目说明或文章全文），用简体中文输出 JSON，不要输出任何其他文字：
{
  "title_zh": "中文标题（意译，20字以内）",
  "one_liner": "一句话核心观点（40字以内，直接说结论）",
  "key_points": ["3-5 条要点，每条一句话，尽量保留具体数字、时间点、公司名"],
  "so_what": "对 CEO 的启发：这对商业决策/投资/行业判断意味着什么（60字以内）",
  "tags": ["从 科技未来/中美经济/人工智能/资本市场 中选 1-2 个"],
  "source_quality": "full 或 partial（只有简介/节目说明、信息不完整时填 partial）"
}
如果原文信息很少，就只总结能确定的内容，不要编造。"""


def build_input(it, person):
    body = it.get("transcript") or it.get("original") or ""
    src = "视频字幕" if it.get("transcript") else ("视频简介" if it["platform"] == "youtube" else "正文/节目说明")
    return (f"人物：{person['name']}（{person['title']}）\n"
            f"标题：{it['title']}\n发布：{it['published']}\n来源类型：{src}\n\n"
            f"内容：\n{body[:50000]}")


def parse_json(text):
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no json")
    return json.loads(m.group(0))


def main():
    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        print("未设置 ANTHROPIC_API_KEY，跳过总结", file=sys.stderr)
        return
    import anthropic
    client = anthropic.Anthropic()

    people = {p["id"]: p for p in json.loads(PEOPLE.read_text())["people"]}
    items = json.loads(ITEMS.read_text())["items"]
    sums = json.loads(SUMS.read_text()) if SUMS.exists() else {}
    todo = [it for it in items if it["id"] not in sums][:MAX_PER_RUN]
    print(f"待总结 {len(todo)} 条", file=sys.stderr)

    for it in todo:
        try:
            resp = client.beta.messages.create(
                model=MODEL,
                max_tokens=4000,
                system=SYSTEM,
                output_config={"effort": EFFORT},
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                messages=[{"role": "user", "content": build_input(it, people[it["person"]])}],
            )
            if resp.stop_reason == "refusal":
                print(f"  拒绝 {it['id']}", file=sys.stderr)
                continue
            text = "".join(b.text for b in resp.content if b.type == "text")
            s = parse_json(text)
            s["model"] = resp.model
            sums[it["id"]] = s
            print(f"  ✓ {s.get('title_zh')}", file=sys.stderr)
        except anthropic.AuthenticationError:
            print("API key 无效，停止", file=sys.stderr)
            break
        except anthropic.RateLimitError:
            print("触发限流，下次再继续", file=sys.stderr)
            break
        except (anthropic.APIStatusError, anthropic.APIConnectionError, ValueError) as e:
            print(f"  失败 {it['id']}: {type(e).__name__} {e}", file=sys.stderr)
        SUMS.write_text(json.dumps(sums, ensure_ascii=False, indent=1))

    SUMS.write_text(json.dumps(sums, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
