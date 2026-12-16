# 世界的认知 · 每日学习 PWA

每天自动抓取 10 位科技未来 / 中美经济 / AI / 资本市场代表人物的最新内容，生成中文总结，附原文、原链接和互动数据（播放、点赞、评论、转发），发布为可安装到手机的 PWA。

- `config/people.json`：人物名单与抓取来源（改这里即可增删人物）
- `scripts/fetch.py`：抓取（YouTube 官方 RSS / 搜索、博客与 Substack RSS、Apple Podcasts）
- `scripts/summarize.py`：调用 Claude 生成中文总结（需仓库 Secret `ANTHROPIC_API_KEY`）
- `scripts/build.py`：合并为 `site/data.json`
- `.github/workflows/daily.yml`：每天香港时间 05:17 运行并发布到 GitHub Pages

X（推特）官方 API 需付费，暂不抓取；公众号没有公开接口，暂不抓取。
