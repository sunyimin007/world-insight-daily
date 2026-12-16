#!/usr/bin/env python3
"""抓取 config/people.json 中各人物的最新公开内容，写入 data/items.json。

来源类型：
  youtube_channel  通过 @handle 解析频道 ID，读官方 RSS（含播放量、点赞数）
  youtube_search   在 YouTube 搜索关键词（按上传时间），用于没有官方频道的人物
  rss              博客 / Substack / 播客 RSS；Substack 额外读取点赞/评论数
  podcast_search   通过 Apple Podcasts 搜索接口找到播客 RSS
每次运行会刷新已有条目的互动数据，只保留最近 KEEP_DAYS 天的内容。
"""
import hashlib
import json
import re
import sys
import time
import html
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import quote, urlparse

import requests

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config" / "people.json"
ITEMS = ROOT / "data" / "items.json"
CACHE = ROOT / "data" / "resolve_cache.json"

KEEP_DAYS = 45          # 页面保留最近多少天
NEW_WINDOW_DAYS = 21    # 首次发现的条目最多回溯多少天
MAX_PER_SOURCE = 6      # 每个来源每次最多取几条
MIN_KEEP = 2            # 每个来源/人物至少保留几条（照顾低频更新的人物）
OLD_LIMIT_DAYS = 180    # 低频人物最多回溯多少天
UA = {"User-Agent": "Mozilla/5.0 (compatible; daily-insight-bot/1.0)",
      "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8"}

NS = {
    "atom": "http://www.w3.org/2005/Atom",
    "media": "http://search.yahoo.com/mrss/",
    "yt": "http://www.youtube.com/xml/schemas/2015",
    "itunes": "http://www.itunes.com/dtds/podcast-1.0.dtd",
    "content": "http://purl.org/rss/1.0/modules/content/",
}

session = requests.Session()
session.headers.update(UA)


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def get(url, **kw):
    for i in range(3):
        try:
            r = session.get(url, timeout=25, **kw)
            if r.status_code == 200:
                return r
            log(f"  HTTP {r.status_code} {url}")
            if r.status_code in (403, 404):
                return None
        except requests.RequestException as e:
            log(f"  error {e} {url}")
        time.sleep(2 * (i + 1))
    return None


def iso(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_date(s):
    if not s:
        return None
    s = s.strip()
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        pass
    try:
        return parsedate_to_datetime(s)
    except (TypeError, ValueError):
        return None


def strip_html(s, limit=None):
    if not s:
        return ""
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s, flags=re.S | re.I)
    s = re.sub(r"<br\s*/?>|</p>|</li>|</h\d>", "\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    s = re.sub(r"[ \t ]+", " ", s)
    s = re.sub(r"\n\s*\n+", "\n\n", s).strip()
    return s[:limit] if limit else s


def item_id(url):
    return hashlib.sha1(url.encode()).hexdigest()[:12]


# ---------------- YouTube ----------------

def resolve_handle(handle, cache):
    key = "yt:" + handle
    if key in cache:
        return cache[key]
    r = get(f"https://www.youtube.com/{handle}")
    if not r:
        return None
    m = (re.search(r'"externalId":"(UC[\w-]{22})"', r.text)
         or re.search(r'channel_id=(UC[\w-]{22})', r.text)
         or re.search(r'"channelId":"(UC[\w-]{22})"', r.text))
    if m:
        cache[key] = m.group(1)
        return m.group(1)
    return None


def youtube_channel(src, cache):
    cid = None
    for h in src["handles"]:
        cid = resolve_handle(h, cache)
        if cid:
            break
    if not cid:
        log(f"  无法解析频道 {src['handles']}")
        return []
    r = get(f"https://www.youtube.com/feeds/videos.xml?channel_id={cid}")
    if not r:
        return []
    root = ET.fromstring(r.content)
    out = []
    for e in root.findall("atom:entry", NS)[:MAX_PER_SOURCE * 2]:
        vid = e.findtext("yt:videoId", namespaces=NS)
        url = f"https://www.youtube.com/watch?v={vid}"
        g = e.find("media:group", NS)
        desc = g.findtext("media:description", default="", namespaces=NS) if g is not None else ""
        views = likes = None
        if g is not None:
            st = g.find("media:community/media:statistics", NS)
            sr = g.find("media:community/media:starRating", NS)
            views = int(st.get("views")) if st is not None and st.get("views") else None
            likes = int(sr.get("count")) if sr is not None and sr.get("count") else None
        is_short = "/shorts/" in (e.find("atom:link", NS).get("href") if e.find("atom:link", NS) is not None else "")
        out.append({
            "url": url, "platform": "youtube", "kind": "short" if is_short else "video",
            "title": e.findtext("atom:title", namespaces=NS),
            "author": e.findtext("atom:author/atom:name", namespaces=NS),
            "published": e.findtext("atom:published", namespaces=NS),
            "original": desc,
            "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            "video_id": vid,
            "metrics": {"views": views, "likes": likes},
        })
    return out


def _yt_initial_data(text):
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", text, re.S)
    if not m:
        m = re.search(r'window\["ytInitialData"\] = (\{.*?\});', text, re.S)
    return json.loads(m.group(1)) if m else None


def _walk(o, key):
    if isinstance(o, dict):
        if key in o:
            yield o[key]
        for v in o.values():
            yield from _walk(v, key)
    elif isinstance(o, list):
        for v in o:
            yield from _walk(v, key)


def _num(s):
    if not s:
        return None
    s = s.replace(",", "").replace("次观看", "").replace("views", "").replace("view", "").strip()
    m = re.match(r"([\d.]+)\s*([KMB万亿]?)", s, re.I)
    if not m:
        return None
    n = float(m.group(1))
    mult = {"K": 1e3, "M": 1e6, "B": 1e9, "万": 1e4, "亿": 1e8}.get(m.group(2).upper() if m.group(2) else "", 1)
    return int(n * mult)


def _rel_to_date(s):
    """YouTube 搜索结果只给“3天前”这类相对时间，换算为近似日期。"""
    now = datetime.now(timezone.utc)
    if not s:
        return iso(now)
    m = re.search(r"(\d+)\s*(second|minute|hour|day|week|month|year|秒|分钟|小时|天|周|个月|年)", s)
    if not m:
        return iso(now)
    n = int(m.group(1))
    unit = m.group(2)
    days = {"second": 0, "秒": 0, "minute": 0, "分钟": 0, "hour": n / 24, "小时": n / 24,
            "day": n, "天": n, "week": 7 * n, "周": 7 * n, "month": 30 * n, "个月": 30 * n,
            "year": 365 * n, "年": 365 * n}[unit]
    return iso(now - timedelta(days=days))


def youtube_search(src, cache):
    q = quote(src["query"])
    # sp=CAI%3D 按上传日期排序
    r = get(f"https://www.youtube.com/results?search_query={q}&sp=CAI%253D&hl=zh-CN")
    if not r:
        return []
    data = _yt_initial_data(r.text)
    if not data:
        log("  搜索页解析失败")
        return []
    out = []
    for v in _walk(data, "videoRenderer"):
        vid = v.get("videoId")
        title = "".join(x.get("text", "") for x in v.get("title", {}).get("runs", []))
        if src.get("must_contain") and src["must_contain"].lower() not in title.lower():
            continue
        views = _num(v.get("viewCountText", {}).get("simpleText"))
        if src.get("min_views") and (views or 0) < src["min_views"]:
            continue
        desc = "".join(x.get("text", "") for s in v.get("detailedMetadataSnippets", [])
                       for x in s.get("snippetText", {}).get("runs", []))
        out.append({
            "url": f"https://www.youtube.com/watch?v={vid}", "platform": "youtube", "kind": "video",
            "title": title,
            "author": "".join(x.get("text", "") for x in v.get("ownerText", {}).get("runs", [])),
            "published": _rel_to_date(v.get("publishedTimeText", {}).get("simpleText")),
            "published_approx": True,
            "original": desc,
            "thumb": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            "video_id": vid,
            "metrics": {"views": views},
        })
        if len(out) >= MAX_PER_SOURCE:
            break
    return out


def youtube_details(item):
    """从视频页补充点赞数、完整简介（RSS 拿不到的情况下）。"""
    r = get(item["url"] + "&hl=en")
    if not r:
        return
    m = re.search(r'"shortDescription":"(.*?)","isCrawlable"', r.text, re.S)
    if m:
        try:
            item["original"] = json.loads('"' + m.group(1) + '"')
        except json.JSONDecodeError:
            pass
    m = re.search(r'"viewCount":"(\d+)"', r.text)
    if m:
        item["metrics"]["views"] = int(m.group(1))
    m = re.search(r'"likeCount":"?(\d+)', r.text) or re.search(r'like this video along with ([\d,]+) other', r.text)
    if m:
        item["metrics"]["likes"] = int(m.group(1).replace(",", ""))
    m = re.search(r'"publishDate":"([^"]+)"', r.text)
    if m and item.get("published_approx"):
        d = parse_date(m.group(1))
        if d:
            item["published"] = iso(d)
            item.pop("published_approx", None)


def youtube_transcript(video_id):
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
        api = YouTubeTranscriptApi()
        t = api.fetch(video_id, languages=["zh-Hans", "zh-CN", "zh", "zh-Hant", "zh-TW", "en"])
        return " ".join(s.text for s in t)[:60000]
    except Exception as e:  # 被 YouTube 限制时直接放弃，用简介总结
        log(f"  无字幕 {video_id}: {type(e).__name__}")
        return None


# ---------------- RSS / 播客 ----------------

BROWSER_UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")


def rss(src, cache):
    r = get(src["url"], headers={"User-Agent": BROWSER_UA, "Accept": "application/rss+xml, application/xml;q=0.9, */*;q=0.8"})
    if not r:
        return []
    raw = r.content.lstrip(b"\xef\xbb\xbf \t\r\n")
    try:
        root = ET.fromstring(raw)
    except ET.ParseError as e:
        log(f"  RSS 解析失败 {e}; 前 200 字节: {raw[:200]!r}; content-type={r.headers.get('content-type')}")
        return []
    kind = src.get("kind", "article")
    out = []
    if root.tag.endswith("rss") or root.find("channel") is not None:
        ch = root.find("channel")
        feed_title = ch.findtext("title")
        for it in ch.findall("item")[:MAX_PER_SOURCE]:
            link = it.findtext("link") or ""
            enc = it.find("enclosure")
            audio = enc.get("url") if enc is not None else None
            if not link and audio:
                link = audio
            body = it.findtext("content:encoded", namespaces=NS) or it.findtext("description") or ""
            img = it.find("itunes:image", NS)
            out.append({
                "url": link, "platform": "podcast" if audio else urlparse(link).netloc,
                "kind": "podcast" if audio else kind,
                "title": it.findtext("title"), "author": feed_title,
                "published": iso(parse_date(it.findtext("pubDate")) or datetime.now(timezone.utc)),
                "original": strip_html(body, 40000), "audio": audio,
                "duration": it.findtext("itunes:duration", namespaces=NS),
                "thumb": img.get("href") if img is not None else None,
                "metrics": {},
            })
    else:  # Atom
        feed_title = root.findtext("atom:title", namespaces=NS)
        for e in root.findall("atom:entry", NS)[:MAX_PER_SOURCE]:
            link_el = e.find("atom:link[@rel='alternate']", NS)
            if link_el is None:
                link_el = e.find("atom:link", NS)
            link = link_el.get("href") if link_el is not None else ""
            body = e.findtext("atom:content", namespaces=NS) or e.findtext("atom:summary", namespaces=NS) or ""
            out.append({
                "url": link, "platform": urlparse(link).netloc, "kind": kind,
                "title": e.findtext("atom:title", namespaces=NS), "author": feed_title,
                "published": iso(parse_date(e.findtext("atom:published", namespaces=NS)
                                            or e.findtext("atom:updated", namespaces=NS))
                                 or datetime.now(timezone.utc)),
                "original": strip_html(body, 40000), "metrics": {},
            })
    for it in out:
        substack_metrics(it)
    return out


def substack_metrics(item):
    """Substack 文章：读取公开 API 中的点赞、评论、转发数。"""
    u = urlparse(item["url"])
    m = re.match(r"/p/([^/?#]+)", u.path or "")
    if not m:
        return
    r = get(f"{u.scheme}://{u.netloc}/api/v1/posts/{m.group(1)}")
    if not r:
        return
    try:
        j = r.json()
    except ValueError:
        return
    item["metrics"].update({
        "likes": j.get("reaction_count"),
        "comments": j.get("comment_count"),
        "shares": j.get("restacks"),
    })
    if j.get("body_html") and len(item.get("original", "")) < 2000:
        item["original"] = strip_html(j["body_html"], 40000)


def itunes_episodes(cid, src):
    """RSS 抓不到时（如小宇宙源），用 Apple Podcasts 公开接口读取最新单集。"""
    r = get(f"https://itunes.apple.com/lookup?id={cid}&entity=podcastEpisode&limit={MAX_PER_SOURCE + 1}&country=cn")
    if not r:
        return []
    out = []
    for e in r.json().get("results", []):
        if e.get("wrapperType") != "podcastEpisode":
            continue
        ms = e.get("trackTimeMillis")
        out.append({
            "url": e.get("trackViewUrl") or e.get("episodeUrl"), "platform": "podcast", "kind": "podcast",
            "title": e.get("trackName"), "author": e.get("collectionName"),
            "published": e.get("releaseDate"), "original": strip_html(e.get("description") or "", 40000),
            "audio": e.get("episodeUrl"), "thumb": e.get("artworkUrl600"),
            "duration": f"{ms // 3600000}:{ms // 60000 % 60:02d}:00" if ms else None,
            "metrics": {},
        })
    return out


def podcast_search(src, cache):
    key = "pod:" + src["term"]
    feed, cid = cache.get(key), cache.get(key + ":id")
    if not cid:
        r = get(f"https://itunes.apple.com/search?media=podcast&limit=5&country=cn&term={quote(src['term'])}")
        if not r:
            return []
        res = r.json().get("results", [])
        if src.get("must_contain"):
            res = [x for x in res if src["must_contain"].lower() in (x.get("collectionName") or "").lower()]
        if not res:
            log(f"  找不到播客 {src['term']}")
            return []
        feed, cid = res[0].get("feedUrl"), res[0].get("collectionId")
        log(f"  播客解析：{res[0].get('collectionName')} -> {feed}")
        cache[key], cache[key + ":id"], cache[key + ":name"] = feed, cid, res[0].get("collectionName")
    items = rss({"url": feed, "kind": "podcast"}, cache) if feed else []
    if not items and cid:
        log("  改用 Apple Podcasts 单集接口")
        items = itunes_episodes(cid, src)
    return items


def x_user(src, cache):
    """X（推特）官方 API v2：读取用户最新原创帖子（不含回复和转推）。
    需要环境变量 X_BEARER_TOKEN；按量计费，用 since_id 只取新帖以节省费用。"""
    import os
    token = os.environ.get("X_BEARER_TOKEN")
    if not token:
        log("  未设置 X_BEARER_TOKEN，跳过")
        return []
    h = {"Authorization": f"Bearer {token}"}
    uname = src["username"]
    key = "x:" + uname.lower()
    uid = cache.get(key)
    if not uid:
        r = get(f"https://api.x.com/2/users/by/username/{uname}", headers=h)
        if not r:
            return []
        uid = r.json().get("data", {}).get("id")
        if not uid:
            log(f"  找不到 X 用户 {uname}")
            return []
        cache[key] = uid
    params = {"max_results": 5 if not cache.get(key + ":since") else 20,
              "exclude": "replies,retweets",
              "tweet.fields": "created_at,public_metrics,note_tweet,entities"}
    if cache.get(key + ":since"):
        params["since_id"] = cache[key + ":since"]
    r = get(f"https://api.x.com/2/users/{uid}/tweets", headers=h, params=params)
    if not r:
        return []
    j = r.json()
    data = j.get("data", [])
    if j.get("meta", {}).get("newest_id"):
        cache[key + ":since"] = j["meta"]["newest_id"]
    out = []
    for t in data:
        text = (t.get("note_tweet") or {}).get("text") or t.get("text", "")
        for u in (t.get("entities") or {}).get("urls", []):
            if u.get("url") and u.get("expanded_url"):
                text = text.replace(u["url"], u["expanded_url"])
        m = t.get("public_metrics", {})
        if src.get("min_likes") and m.get("like_count", 0) < src["min_likes"]:
            continue
        first = text.strip().split("\n")[0]
        out.append({
            "url": f"https://x.com/{uname}/status/{t['id']}", "platform": "x", "kind": "post",
            "title": first[:90] + ("…" if len(first) > 90 else ""),
            "author": "@" + uname, "published": t.get("created_at"),
            "original": text,
            "metrics": {"views": m.get("impression_count"), "likes": m.get("like_count"),
                        "comments": m.get("reply_count"), "shares": (m.get("retweet_count") or 0) + (m.get("quote_count") or 0)},
        })
    return out


HANDLERS = {
    "x_user": x_user,
    "youtube_channel": youtube_channel,
    "youtube_search": youtube_search,
    "rss": rss,
    "podcast_search": podcast_search,
}


def main():
    people = json.loads(CONFIG.read_text())["people"]
    existing = json.loads(ITEMS.read_text()) if ITEMS.exists() else {"items": []}
    by_id = {it["id"]: it for it in existing["items"]}
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    now = datetime.now(timezone.utc)
    status = {}

    for p in people:
        got = 0
        for src in p["sources"]:
            log(f"[{p['name']}] {src['type']} {src.get('handles') or src.get('url') or src.get('query') or src.get('term')}")
            try:
                items = HANDLERS[src["type"]](src, cache)
            except Exception as e:
                log(f"  失败：{type(e).__name__}: {e}")
                items = []
            excl = src.get("exclude", []) + p.get("exclude", [])
            items = [x for x in items if x.get("url") and x.get("title")
                     and not any(e.lower() in x["title"].lower() for e in excl)]
            for idx, it in enumerate(items):
                it["id"] = item_id(it["url"])
                it["person"] = p["id"]
                pub = parse_date(it["published"])
                if pub:
                    it["published"] = iso(pub)
                old = by_id.get(it["id"])
                if old:
                    # 只刷新互动数据
                    old["metrics"] = {k: v for k, v in {**old.get("metrics", {}), **it["metrics"]}.items() if v is not None}
                    old["metrics_updated"] = iso(now)
                    got += 1
                    continue
                # 低频人物：每个来源至少保留最新 MIN_KEEP 条（不超过 OLD_LIMIT_DAYS 天）
                if pub and now - pub > timedelta(days=NEW_WINDOW_DAYS) and not (
                        idx < MIN_KEEP and now - pub < timedelta(days=OLD_LIMIT_DAYS)):
                    continue
                if it["platform"] == "youtube":
                    if it.get("kind") == "short":
                        continue  # 跳过 Shorts
                    if it.get("published_approx") or it["metrics"].get("likes") is None:
                        youtube_details(it)
                    tr = youtube_transcript(it["video_id"])
                    if tr:
                        it["transcript"] = tr
                it["metrics"] = {k: v for k, v in it["metrics"].items() if v is not None}
                it["fetched"] = iso(now)
                it["metrics_updated"] = iso(now)
                by_id[it["id"]] = it
                got += 1
        status[p["id"]] = got
        log(f"  => {got} 条")

    cutoff = now - timedelta(days=KEEP_DAYS)
    newest = {}
    for it in sorted(by_id.values(), key=lambda x: x["published"], reverse=True):
        newest.setdefault(it["person"], []).append(it["id"])
    keep_ids = {i for ids in newest.values() for i in ids[:MIN_KEEP]}
    valid_people = {p["id"] for p in people}
    items = [it for it in by_id.values() if it["person"] in valid_people and
             ((parse_date(it["published"]) or now) >= cutoff or it["id"] in keep_ids)]
    items.sort(key=lambda x: x["published"], reverse=True)
    ITEMS.parent.mkdir(parents=True, exist_ok=True)
    ITEMS.write_text(json.dumps({"updated": iso(now), "status": status, "items": items},
                                ensure_ascii=False, indent=1))
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1))
    log(f"共 {len(items)} 条；各人物：{status}")


if __name__ == "__main__":
    main()
