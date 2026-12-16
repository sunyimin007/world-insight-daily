# Claude 每日总结任务说明

每天 GitHub Actions 先抓取（香港时间 05:17），之后 Claude 定时任务执行：

1. `git pull`，运行 `python3 scripts/pending.py 40` 取出没有总结的条目。
2. 逐条阅读，按 `scripts/summarize.py` 里 SYSTEM 提示词的 JSON 结构写中文总结
   （title_zh / one_liner / key_points / so_what / tags / source_quality）。
   只根据给出的内容总结，不编造；只有简介时 source_quality 填 partial。
3. 合并写入 `data/summaries.json`（键为条目 id，保留已有内容），提交并 push 到 main。
4. push 会触发工作流重新生成网页并发布到 GitHub Pages。
