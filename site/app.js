(() => {
  const TOPICS = ["全部", "人工智能", "科技未来", "中美经济", "资本市场"];
  const PAGE = 25;
  const COLORS = ["#2f5bea", "#e5484d", "#12a150", "#f08c00", "#8e4ec6", "#0d9488", "#db2777", "#4f46e5", "#ca8a04", "#0284c7", "#64748b", "#16a34a"];
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
    set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  };
  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M7 5v14l11-7z"/></svg>',
    like: '<svg viewBox="0 0 24 24"><path d="M7 11v9H4v-9zM7 11l4-7c1.5 0 2.5 1 2.2 2.5L12.5 10H19a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 17.8 20H7"/></svg>',
    cmt: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
    time: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
    ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="M7 4h10v16l-5-3.5L7 20z"/></svg>',
  };

  let DATA = { items: [], people: [] };
  let P = {};
  const state = { tab: "feed", topic: "全部", person: null, q: "", shown: PAGE, openId: null, list: [] };
  let read = new Set(store.get("read", [])), saved = new Set(store.get("saved", []));
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // ---------- 工具 ----------
  const fmtNum = (n) => n == null ? null : n >= 1e8 ? (n / 1e8).toFixed(1).replace(/\.0$/, "") + "亿" : n >= 1e4 ? (n / 1e4).toFixed(1).replace(/\.0$/, "") + "万" : n.toLocaleString();
  const dayKey = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const ago = (iso) => {
    const h = (Date.now() - new Date(iso)) / 36e5;
    if (h < 1) return "刚刚"; if (h < 24) return Math.floor(h) + " 小时前";
    if (h < 24 * 7) return Math.floor(h / 24) + " 天前";
    const t = new Date(iso); return `${t.getMonth() + 1}月${t.getDate()}日`;
  };
  const dayLabel = (iso) => {
    const d = new Date(iso), now = new Date(), y = new Date(Date.now() - 864e5);
    if (dayKey(d) === dayKey(now)) return "今天";
    if (dayKey(d) === dayKey(y)) return "昨天";
    return `${d.getMonth() + 1}月${d.getDate()}日 · 周${"日一二三四五六"[d.getDay()]}`;
  };
  const color = (id) => { const i = DATA.people.findIndex((p) => p.id === id); if (i >= 0) return COLORS[i % COLORS.length]; let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
  const avatar = (pid, cls = "") => { const p = P[pid] || { name: "?" }; return `<span class="avatar ${cls}" style="background:${color(pid)}">${esc([...p.name][0])}</span>`; };
  const plat = (it) => it.platform === "x" ? ["x", "X"] : it.platform === "youtube" ? ["youtube", "视频"] : it.kind === "podcast" ? ["podcast", "播客"] : ["article", "文章"];
  const readMins = (it) => it.summary ? 1 + Math.ceil(((it.summary.key_points || []).join("").length + (it.summary.one_liner || "").length) / 400) : 2;
  const tagsOf = (it) => it.summary?.tags || P[it.person]?.topics || [];

  // ---------- 过滤 ----------
  function filtered() {
    const q = state.q.trim().toLowerCase();
    return DATA.items.filter((it) => {
      if (state.person && it.person !== state.person) return false;
      if (state.topic !== "全部" && !tagsOf(it).includes(state.topic)) return false;
      if (q) {
        const hay = [it.title, it.summary?.title_zh, it.summary?.one_liner, (it.summary?.key_points || []).join(" "), P[it.person]?.name].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  // ---------- 组件 ----------
  function statInline(it) {
    const m = it.metrics || {}, out = [];
    if (it.heat === 3) out.push('<span class="heat heat-3">高热度</span>');
    else if (it.heat === 2) out.push('<span class="heat heat-2">较热</span>');
    if (m.views != null && m.views > 0) out.push(`<span class="stat">${ICON.play}${fmtNum(m.views)}</span>`);
    if (m.likes != null) out.push(`<span class="stat">${ICON.like}${fmtNum(m.likes)}</span>`);
    if (m.comments != null && m.views == null) out.push(`<span class="stat">${ICON.cmt}${fmtNum(m.comments)}</span>`);
    if (it.duration && !m.views) out.push(`<span class="stat">${ICON.time}${esc(it.duration)}</span>`);
    return out.join("");
  }

  function card(it, feature = false) {
    const p = P[it.person] || { name: "?" }, s = it.summary, [pc, pl] = plat(it), isRead = read.has(it.id);
    const thumb = it.thumb ? `<img class="thumb" loading="lazy" src="${esc(it.thumb)}" alt="" onerror="this.remove()">` : "";
    return `<article class="card ${feature ? "feature" : ""} ${isRead ? "read" : ""}" data-id="${it.id}">
      <div class="meta">${avatar(it.person)}<b>${esc(p.name)}</b><span class="plat ${pc}">${pl}</span>
        <span class="when">${ago(it.published)}</span>${isRead ? "" : '<span class="unread-dot"></span>'}</div>
      <div class="body"><div class="txt">
        <h3>${esc(s?.title_zh || it.title)}</h3>
        ${s ? `<p class="one">${esc(s.one_liner)}</p>` : '<p class="pending">中文总结生成中，可先看原文</p>'}
      </div>${thumb}</div>
      <div class="foot">${statInline(it)}${s?.source_quality === "partial" ? '<span class="partial">· 据简介</span>' : ""}
        <span class="tags">${tagsOf(it).slice(0, 2).map((t) => `<span class="tag">${t}</span>`).join("")}</span></div>
    </article>`;
  }

  function renderFilters() {
    const f = $("#filters");
    if (state.tab !== "feed") { f.innerHTML = ""; return; }
    f.innerHTML = `<div class="scroller">${TOPICS.map((t) => `<button class="chip ${t === state.topic ? "active" : ""}" data-topic="${t}">${t}</button>`).join("")}</div>
      <div class="scroller people-strip">${DATA.people.map((p) => `<button class="p ${state.person === p.id ? "active" : ""}" data-pick="${p.id}">
        ${avatar(p.id)}<span class="nm">${esc(p.name.split(" / ")[0])}</span></button>`).join("")}</div>`;
  }

  function hero(items) {
    const recent = items.filter((x) => Date.now() - new Date(x.published) < 3 * 864e5);
    if (!recent.length) return "";
    const done = recent.filter((x) => read.has(x.id)).length, left = recent.length - done;
    const mins = recent.filter((x) => !read.has(x.id)).reduce((a, x) => a + readMins(x), 0);
    const C = 2 * Math.PI * 24, pct = done / recent.length;
    return `<div class="hero"><svg class="ring" viewBox="0 0 56 56"><circle class="bg" cx="28" cy="28" r="24"/>
      <circle class="fg" cx="28" cy="28" r="24" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct)}"/></svg>
      <div><div class="big">${left ? `近 3 天还有 ${left} 条没读` : "近 3 天的内容都读完了 🎉"}</div>
      <div class="sub">${left ? `全部读完约 ${mins} 分钟 · 已读 ${done}/${recent.length}` : "可以去人物页看看往期内容"}</div></div></div>`;
  }

  function renderFeed() {
    const items = filtered();
    state.list = items;
    if (!items.length) return `<div class="empty">${state.q ? "没有找到相关内容" : "暂无内容，明早更新后再来看看"}</div>`;
    let html = "";
    const plain = state.topic === "全部" && !state.person && !state.q;
    let rest = items;
    if (plain) {
      html += hero(items);
      const recent = items.filter((x) => x.summary && Date.now() - new Date(x.published) < 3 * 864e5);
      const must = [...recent].sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3);
      if (must.length) {
        html += `<div class="section-title">今日必看<small>近 3 天热度最高</small></div>` + must.map((x, i) => card(x, i === 0)).join("");
        const ids = new Set(must.map((x) => x.id));
        rest = items.filter((x) => !ids.has(x.id));
      }
    }
    let last = null;
    rest.slice(0, state.shown).forEach((it) => {
      const lab = dayLabel(it.published);
      if (lab !== last) {
        const n = rest.filter((x) => dayLabel(x.published) === lab).length;
        html += `<div class="section-title">${lab}<small>${n} 条</small></div>`;
        last = lab;
      }
      html += card(it);
    });
    if (rest.length > state.shown) html += `<button class="more" data-more="1">再看 ${Math.min(PAGE, rest.length - state.shown)} 条（共 ${rest.length}）</button>`;
    return html;
  }

  function renderPeople() {
    const counts = {}, unread = {};
    DATA.items.forEach((x) => { counts[x.person] = (counts[x.person] || 0) + 1; if (!read.has(x.id)) unread[x.person] = (unread[x.person] || 0) + 1; });
    return `<div class="section-title">关注的 ${DATA.people.length} 位人物<small>点击只看 TA 的内容</small></div>` +
      DATA.people.map((p) => `<article class="card person-card" data-person="${p.id}">${avatar(p.id)}
        <div style="flex:1;min-width:0"><h3>${esc(p.name)}</h3><div class="ttl">${esc(p.title)}</div>
        <p class="why">${esc(p.why)}</p>
        <div class="row">${p.topics.map((t) => `<span class="tag">${t}</span>`).join("")}
          <span class="count">${counts[p.id] || 0} 条${unread[p.id] ? ` · ${unread[p.id]} 未读` : ""} ›</span></div></div></article>`).join("");
  }

  function renderSaved() {
    const arc = store.get("savedArchive", {});
    const all = [...saved].map((id) => DATA.items.find((x) => x.id === id) || arc[id]).filter(Boolean)
      .sort((a, b) => b.published.localeCompare(a.published));
    state.list = all;
    return all.length ? `<div class="section-title">我的收藏<small>${all.length} 条</small></div>` + all.map((x) => card(x)).join("")
      : `<div class="empty">在详情页点「收藏」，<br>重要观点可以反复看</div>`;
  }

  function render() {
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === state.tab));
    $("#page-title").textContent = { feed: "世界的认知", people: "人物", saved: "收藏" }[state.tab];
    renderFilters();
    $("#view").innerHTML = state.tab === "feed" ? renderFeed() : state.tab === "people" ? renderPeople() : renderSaved();
  }

  // ---------- 详情 ----------
  function openItem(id, push = true) {
    const arc = store.get("savedArchive", {});
    const it = DATA.items.find((x) => x.id === id) || arc[id];
    if (!it) return;
    const p = P[it.person] || { name: "?" }, s = it.summary, m = it.metrics || {}, [pc, pl] = plat(it);
    read.add(id); store.set("read", [...read]);
    state.openId = id;
    const stats = [["views", "播放/浏览"], ["likes", "点赞"], ["comments", "评论"], ["shares", "转发"]]
      .filter(([k]) => m[k] != null && m[k] > 0).map(([k, l]) => `<div><b>${fmtNum(m[k])}</b><span>${l}</span></div>`).join("");
    const list = state.list.length ? state.list : DATA.items;
    const idx = list.findIndex((x) => x.id === id);
    const next = list.slice(idx + 1).find((x) => !read.has(x.id)) || list[idx + 1];
    $("#sheet-body").innerHTML = `<div class="grab"></div>
      <div class="meta">${avatar(it.person)}<b>${esc(p.name)}</b><span class="plat ${pc}">${pl}</span>
        <span>${new Date(it.published).toLocaleDateString("zh-CN", { month: "long", day: "numeric" })}</span></div>
      <h2>${esc(s?.title_zh || it.title)}</h2>
      ${s?.title_zh ? `<div class="orig-title">${esc(it.title)}</div>` : ""}
      ${stats ? `<div class="stats-row">${stats}</div>` : ""}
      ${it.thumb ? `<img class="cover" src="${esc(it.thumb)}" alt="" onerror="this.remove()">` : ""}
      ${s ? `
        <div class="block"><h4>核心观点</h4><p class="lead">${esc(s.one_liner)}</p></div>
        <div class="block"><h4>要点</h4><ol>${(s.key_points || []).map((k) => `<li>${esc(k)}</li>`).join("")}</ol></div>
        <div class="insight"><b>对你的启发</b>${esc(s.so_what)}</div>
        ${s.source_quality === "partial" ? `<p class="note">这条只拿到${esc(it.original_type)}，总结可能不完整，建议打开原链接看完整内容。</p>` : ""}
      ` : `<p class="note">中文总结还没生成，可以先看下方原文。</p>`}
      ${it.audio ? `<audio controls preload="none" src="${esc(it.audio)}"></audio>` : ""}
      <div class="actions">
        <a class="btn primary" href="${esc(it.url)}" target="_blank" rel="noopener">${ICON.ext}打开原链接</a>
        <button class="btn ${saved.has(id) ? "on" : ""}" data-save="${id}">${ICON.star}${saved.has(id) ? "已收藏" : "收藏"}</button>
      </div>
      <details class="orig"><summary>原文 · ${esc(it.original_type)}</summary>
        <div class="original">${esc(it.original || "（无）")}${it.original_truncated ? "\n\n……（已截断，完整内容见原链接）" : ""}</div></details>
      ${next ? `<div class="next"><div class="label">下一条</div>${card(next)}</div>` : ""}`;
    $("#sheet").classList.remove("hidden");
    $("#sheet-body").scrollTop = 0;
    document.body.style.overflow = "hidden";
    if (push) history.pushState({ sheet: id }, "", "#" + id);
    else history.replaceState({ sheet: id }, "", "#" + id);
  }

  function closeSheets(fromPop = false) {
    const was = !$("#sheet").classList.contains("hidden") || !$("#settings").classList.contains("hidden");
    $("#sheet").classList.add("hidden"); $("#settings").classList.add("hidden");
    document.body.style.overflow = "";
    state.openId = null;
    if (was && !fromPop && history.state?.sheet) history.back();
    render();
  }

  // ---------- 设置 ----------
  function openSettings() {
    const theme = store.get("theme", "auto"), fs = store.get("fontScale", 1);
    const seg = (name, cur, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(v) === String(cur) ? "on" : ""}">${l}</button>`).join("")}</div>`;
    const sum = DATA.items.filter((x) => x.summary).length;
    $("#settings-body").innerHTML = `<div class="grab"></div><h2 style="margin:6px 0 4px">设置</h2>
      <div class="set-row"><span>外观</span>${seg("theme", theme, [["auto", "自动"], ["light", "浅色"], ["dark", "深色"]])}</div>
      <div class="set-row"><span>字号</span>${seg("font", fs, [[0.92, "小"], [1, "标准"], [1.1, "大"], [1.22, "特大"]])}</div>
      <div class="set-row"><span>全部标为已读</span><button class="btn" style="flex:none;padding:6px 14px;font-size:13px" data-markall="1">标记</button></div>
      <p class="set-note">内容更新于 ${DATA.updated ? new Date(DATA.updated).toLocaleString("zh-CN", { hour12: false }) : "—"}<br>
      共 ${DATA.items.length} 条，已生成中文总结 ${sum} 条。每天早上约 6:40 更新。</p>`;
    $("#settings").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    history.pushState({ sheet: "settings" }, "", "#settings");
  }

  function applyTheme(t) {
    if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  }

  // ---------- 事件 ----------
  document.addEventListener("click", (e) => {
    const t = e.target;
    const tabBtn = t.closest(".tabs button");
    if (tabBtn) {
      if (state.tab === tabBtn.dataset.tab) { scrollTo({ top: 0, behavior: "smooth" }); return; }
      state.tab = tabBtn.dataset.tab; state.shown = PAGE; render(); scrollTo(0, 0); return;
    }
    const segBtn = t.closest("[data-seg] button");
    if (segBtn) {
      const name = segBtn.parentElement.dataset.seg, v = segBtn.dataset.v;
      if (name === "theme") { store.set("theme", v); applyTheme(v); }
      if (name === "font") { store.set("fontScale", +v); document.documentElement.style.setProperty("--fs", v); }
      segBtn.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === segBtn));
      return;
    }
    if (t.closest("[data-markall]")) { DATA.items.forEach((x) => read.add(x.id)); store.set("read", [...read]); closeSheets(); return; }
    const chip = t.closest("[data-topic]");
    if (chip) { state.topic = chip.dataset.topic; state.shown = PAGE; render(); return; }
    const pick = t.closest("[data-pick]");
    if (pick) { state.person = state.person === pick.dataset.pick ? null : pick.dataset.pick; state.shown = PAGE; render(); return; }
    const per = t.closest("[data-person]");
    if (per) { state.person = per.dataset.person; state.topic = "全部"; state.tab = "feed"; state.shown = PAGE; render(); scrollTo(0, 0); return; }
    if (t.closest("[data-more]")) { state.shown += PAGE; render(); return; }
    const sv = t.closest("[data-save]");
    if (sv) {
      const id = sv.dataset.save, arc = store.get("savedArchive", {});
      if (saved.has(id)) { saved.delete(id); delete arc[id]; }
      else { saved.add(id); arc[id] = DATA.items.find((x) => x.id === id); }
      store.set("saved", [...saved]); store.set("savedArchive", arc);
      sv.classList.toggle("on", saved.has(id));
      sv.innerHTML = ICON.star + (saved.has(id) ? "已收藏" : "收藏");
      return;
    }
    if (t.id === "sheet" || t.id === "settings") { closeSheets(); return; }
    if (t.closest("#btn-search")) {
      const r = $("#search-row"); r.classList.toggle("hidden");
      if (!r.classList.contains("hidden")) $("#search").focus(); else { state.q = ""; $("#search").value = ""; render(); }
      return;
    }
    if (t.closest("#btn-settings")) { openSettings(); return; }
    const c = t.closest(".card[data-id]");
    if (c) openItem(c.dataset.id, !t.closest("#sheet"));
  });

  $("#search").addEventListener("input", (e) => { state.q = e.target.value; state.tab = "feed"; state.shown = PAGE; render(); });
  addEventListener("popstate", () => closeSheets(true));
  addEventListener("scroll", () => $("#top").classList.toggle("scrolled", scrollY > 4), { passive: true });

  // 下滑关闭详情
  let y0 = null;
  $("#sheet").addEventListener("touchstart", (e) => { y0 = $("#sheet-body").scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
  $("#sheet").addEventListener("touchend", (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 110) closeSheets(); y0 = null; }, { passive: true });

  // ---------- 加载 ----------
  const d = new Date();
  $("#today").textContent = `${d.getMonth() + 1}月${d.getDate()}日 · 星期${"日一二三四五六"[d.getDay()]}`;

  async function load() {
    try {
      const r = await fetch("data.json", { cache: "no-cache" });
      DATA = await r.json();
    } catch (e) {
      $("#view").innerHTML = `<div class="empty">加载失败，请联网后重试</div>`;
      return;
    }
    P = Object.fromEntries(DATA.people.map((p) => [p.id, p]));
    render();
    const h = location.hash.slice(1);
    if (h && DATA.items.some((x) => x.id === h)) { history.replaceState(null, "", location.pathname); openItem(h); }
    else if (h) history.replaceState(null, "", location.pathname);
  }

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
  load();
})();
