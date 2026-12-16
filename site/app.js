(() => {
  const TOPICS = ["全部", "科技未来", "中美经济", "人工智能", "资本市场"];
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  };
  let DATA = { items: [], people: [] };
  let tab = "feed", topic = "全部", personFilter = null;
  let read = new Set(store.get("read", [])), saved = new Set(store.get("saved", []));
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const people = () => Object.fromEntries(DATA.people.map((p) => [p.id, p]));

  const fmtNum = (n) => n == null ? null : n >= 1e8 ? (n / 1e8).toFixed(1) + "亿" : n >= 1e4 ? (n / 1e4).toFixed(1) + "万" : String(n);
  const ago = (iso) => {
    const d = (Date.now() - new Date(iso)) / 36e5;
    if (d < 1) return "刚刚"; if (d < 24) return Math.floor(d) + " 小时前";
    if (d < 24 * 7) return Math.floor(d / 24) + " 天前";
    const t = new Date(iso); return `${t.getMonth() + 1}月${t.getDate()}日`;
  };
  const platformLabel = (it) => it.platform === "x" ? "X" : it.platform === "youtube" ? "YouTube" : it.kind === "podcast" ? "播客" : it.platform.replace(/^www\./, "");
  const heatLabel = (h) => h === 3 ? "🔥 高热度" : h === 2 ? "热度中" : h === 1 ? "热度低" : "";

  function stats(it) {
    const m = it.metrics || {}, out = [];
    if (it.heat) out.push(`<span class="heat heat-${it.heat}">${heatLabel(it.heat)}</span>`);
    if (m.views != null) out.push(`<span>▶ ${fmtNum(m.views)} 播放</span>`);
    if (m.likes != null) out.push(`<span>👍 ${fmtNum(m.likes)}</span>`);
    if (m.comments != null) out.push(`<span>💬 ${fmtNum(m.comments)}</span>`);
    if (m.shares != null) out.push(`<span>🔁 ${fmtNum(m.shares)}</span>`);
    if (it.duration) out.push(`<span>⏱ ${esc(it.duration)}</span>`);
    return out.length ? `<div class="stats">${out.join("")}</div>` : "";
  }

  function card(it) {
    const p = people()[it.person] || { name: "?" }, s = it.summary;
    return `<article class="card ${read.has(it.id) ? "read" : ""}" data-id="${it.id}">
      ${read.has(it.id) ? "" : '<span class="dot"></span>'}
      <div class="meta"><span class="avatar">${esc(p.name.slice(0, 1))}</span>
        <b>${esc(p.name)}</b><span>· ${platformLabel(it)} · ${ago(it.published)}</span></div>
      <h3>${esc(s?.title_zh || it.title)}</h3>
      ${s ? `<p class="one">${esc(s.one_liner)}</p>` : '<p class="pending">中文总结生成中，可先看原文</p>'}
      ${s && s.title_zh ? `<div class="orig-title">${esc(it.title)}</div>` : ""}
      ${stats(it)}
    </article>`;
  }

  function filtered() {
    return DATA.items.filter((it) => {
      if (personFilter && it.person !== personFilter) return false;
      if (topic === "全部") return true;
      const tags = it.summary?.tags || people()[it.person]?.topics || [];
      return tags.includes(topic);
    });
  }

  function renderChips() {
    const chips = TOPICS.map((t) => `<button class="chip ${t === topic && !personFilter ? "active" : ""}" data-topic="${t}">${t}</button>`);
    if (personFilter) chips.unshift(`<button class="chip active" data-clear="1">${esc(people()[personFilter].name)} ✕</button>`);
    $("#chips").innerHTML = chips.join("");
    $("#chips").style.display = tab === "people" ? "none" : "flex";
  }

  function renderFeed() {
    const items = filtered();
    if (!items.length) return `<div class="empty">暂无内容，明早更新后再来看看</div>`;
    const recent = items.filter((x) => Date.now() - new Date(x.published) < 3 * 864e5);
    const must = [...recent].filter((x) => x.summary).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, 3);
    const mustIds = new Set(must.map((x) => x.id));
    let html = "";
    if (must.length && !personFilter) html += `<div class="section-title">今日必看 · 近 3 天热度最高</div>` + must.map(card).join("");
    const rest = items.filter((x) => !mustIds.has(x.id));
    const unread = rest.filter((x) => !read.has(x.id)).length;
    html += `<div class="section-title">最新内容 · ${unread} 条未读</div>` + rest.map(card).join("");
    return html;
  }

  function renderPeople() {
    const counts = {};
    DATA.items.forEach((x) => (counts[x.person] = (counts[x.person] || 0) + 1));
    return `<div class="section-title">关注的 ${DATA.people.length} 位人物 · 点击查看他们的内容</div>` +
      DATA.people.map((p) => `<article class="card person" data-person="${p.id}">
        <span class="avatar">${esc(p.name.slice(0, 1))}</span>
        <div><h3>${esc(p.name)}</h3><div class="muted">${esc(p.title)} · 近期 ${counts[p.id] || 0} 条</div>
        <div class="stats">${p.topics.map((t) => `<span class="tag">${t}</span>`).join("")}</div>
        <p class="one" style="margin-top:6px">${esc(p.why)}</p></div></article>`).join("");
  }

  function renderSaved() {
    const items = DATA.items.filter((x) => saved.has(x.id));
    const lost = [...saved].filter((id) => !DATA.items.some((x) => x.id === id));
    const archived = store.get("savedArchive", {});
    const old = lost.map((id) => archived[id]).filter(Boolean);
    const all = [...items, ...old];
    return all.length ? `<div class="section-title">收藏 ${all.length} 条</div>` + all.map(card).join("")
      : `<div class="empty">在详情页点 ⭐ 收藏，方便反复看</div>`;
  }

  function render() {
    document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
    renderChips();
    $("#view").innerHTML = tab === "feed" ? renderFeed() : tab === "people" ? renderPeople() : renderSaved();
    if (DATA.updated) $("#updated").textContent = "更新于 " + ago(DATA.updated) + (navigator.onLine ? "" : " · 离线");
  }

  function openItem(id) {
    const archived = store.get("savedArchive", {});
    const it = DATA.items.find((x) => x.id === id) || archived[id];
    if (!it) return;
    const p = people()[it.person] || { name: "?" }, s = it.summary;
    read.add(id); store.set("read", [...read]);
    $("#sheet-body").innerHTML = `
      <button class="close" aria-label="关闭">×</button>
      <div class="meta muted"><b>${esc(p.name)}</b> · ${platformLabel(it)} · ${new Date(it.published).toLocaleDateString("zh-CN")}</div>
      <h2>${esc(s?.title_zh || it.title)}</h2>
      ${s?.title_zh ? `<div class="muted">${esc(it.title)}</div>` : ""}
      ${stats(it)}
      ${it.metrics_updated ? `<div class="muted">互动数据更新于 ${ago(it.metrics_updated)}</div>` : ""}
      ${s ? `
        <div class="box"><h4>核心观点</h4>${esc(s.one_liner)}</div>
        <div class="box"><h4>要点</h4><ul>${(s.key_points || []).map((k) => `<li>${esc(k)}</li>`).join("")}</ul></div>
        <div class="box"><h4>对你的启发</h4>${esc(s.so_what)}</div>
        ${s.source_quality === "partial" ? `<div class="muted">注：此条只拿到${esc(it.original_type)}，总结可能不完整，建议看原链接。</div>` : ""}
      ` : `<div class="box pending">中文总结还没生成，下方是原文。</div>`}
      ${it.audio ? `<audio controls preload="none" src="${esc(it.audio)}"></audio>` : ""}
      <div class="actions">
        <a class="btn primary" href="${esc(it.url)}" target="_blank" rel="noopener">打开原链接</a>
        <button class="btn" data-save="${id}">${saved.has(id) ? "★ 已收藏" : "☆ 收藏"}</button>
      </div>
      <details class="box"><summary>原文（${esc(it.original_type)}）</summary>
        <div class="original">${esc(it.original || "（无）")}${it.original_truncated ? "\n\n……（已截断，完整内容见原链接）" : ""}</div>
      </details>`;
    $("#sheet").classList.remove("hidden");
    document.body.style.overflow = "hidden";
  }

  function closeSheet() { $("#sheet").classList.add("hidden"); document.body.style.overflow = ""; render(); }

  document.addEventListener("click", (e) => {
    const t = e.target;
    const tabBtn = t.closest(".tabs button");
    if (tabBtn) { tab = tabBtn.dataset.tab; if (tab !== "feed") personFilter = null; render(); scrollTo(0, 0); return; }
    if (t.closest("[data-clear]")) { personFilter = null; render(); return; }
    const chip = t.closest("[data-topic]");
    if (chip) { topic = chip.dataset.topic; personFilter = null; render(); return; }
    const per = t.closest("[data-person]");
    if (per) { personFilter = per.dataset.person; topic = "全部"; tab = "feed"; render(); scrollTo(0, 0); return; }
    const sv = t.closest("[data-save]");
    if (sv) {
      const id = sv.dataset.save, arc = store.get("savedArchive", {});
      if (saved.has(id)) { saved.delete(id); delete arc[id]; }
      else { saved.add(id); arc[id] = DATA.items.find((x) => x.id === id); }
      store.set("saved", [...saved]); store.set("savedArchive", arc);
      sv.textContent = saved.has(id) ? "★ 已收藏" : "☆ 收藏"; return;
    }
    if (t.closest(".close") || t.id === "sheet") { closeSheet(); return; }
    const c = t.closest(".card[data-id]");
    if (c) openItem(c.dataset.id);
  });

  async function load() {
    try {
      const r = await fetch("data.json", { cache: "no-cache" });
      DATA = await r.json();
    } catch (e) {
      $("#view").innerHTML = `<div class="empty">加载失败，请联网后重试</div>`;
      return;
    }
    render();
  }

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
  load();
})();
