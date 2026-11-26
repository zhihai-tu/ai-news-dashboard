/* ===== AI 资讯看板 · 前端渲染 ===== */
(() => {
  'use strict';

  const CAT_COLORS = {
    模型发布: '#818cf8',
    产品发布: '#22d3ee',
    行业动态: '#f59e0b',
    AI安全: '#ef4444',
    论文研究: '#a855f7',
    开发实践: '#10b981',
  };
  const PALETTE = ['#818cf8', '#22d3ee', '#f59e0b', '#10b981', '#a855f7', '#ef4444', '#f472b6', '#38bdf8', '#fbbf24', '#4ade80'];
  const colorOf = (name, i = 0) => CAT_COLORS[name] || PALETTE[i % PALETTE.length];

  const $ = (sel) => document.querySelector(sel);
  const state = { items: [], cats: new Set(), tags: new Set(), q: '' };

  const fmtTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const dayKey = (iso) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');

  /* ---------------- 数据加载 ---------------- */
  /**
   * 依次尝试两条数据通道，返回结构完全同构：
   *   ① /api/news    —— EdgeOne 云函数实时读飞书多维表（线上部署）
   *   ② ./news.json  —— 静态镜像快照（GitHub Pages 部署，由导出脚本每日刷新）
   * 静态通道是为了绕开 *.edgeone.cool 域名段被 Google Safe Browsing 误判拦截的问题。
   */
  async function fetchData() {
    try {
      const res = await fetch('/api/news', { cache: 'no-store', headers: { Accept: 'application/json' } });
      const data = await res.json();
      if (data && data.ok === true) return data;
    } catch (_) {
      /* 静态站点没有 /api/news，走快照通道 */
    }
    const res = await fetch('./news.json', { cache: 'no-store' });
    const data = await res.json();
    if (!data || data.ok !== true) {
      throw Object.assign(new Error('数据源返回异常'), { payload: data && data.error });
    }
    return data;
  }

  async function load() {
    const dot = $('#statusDot');
    const label = $('#statusText');
    const btn = $('#refreshBtn');
    dot.className = 'dot busy';
    label.textContent = '正在同步飞书多维表…';
    btn.disabled = true;

    try {
      const data = await fetchData();
      state.items = data.items || [];

      if (data.source === 'snapshot') {
        dot.className = 'dot busy';
        label.textContent = '快照模式 · 授权完成后自动切换实时数据';
        showError(
          Object.assign(
            {
              title: '当前展示的是内置快照（飞书实时接口尚未授权）',
              message:
                '云函数已连上飞书，但应用缺少多维表读取权限，因此先以快照数据兜底展示。完成授权后刷新本页，即为实时数据。',
            },
            data.error || {}
          ),
          true
        );
      } else {
        dot.className = 'dot';
        const prefix = data.source === 'static' ? '静态镜像 · 已同步' : '已同步';
        label.textContent = `${prefix} · ${fmtTime(data.updatedAt || data.fetchedAt)}`;
        $('#alert').classList.remove('show');
      }
      render();
    } catch (err) {
      dot.className = 'dot err';
      label.textContent = '同步失败';
      showError(err.payload || { title: '加载失败', message: err.message, hint: '请稍后重试，或检查云函数日志。' });
      $('#grid').innerHTML = '';
      renderEmpty();
    } finally {
      btn.disabled = false;
    }
  }

  function showError(err, warn = false) {
    const box = $('#alert');
    box.classList.toggle('warn', !!warn);
    $('#alertTitle').textContent = err.title || '出错了';
    const steps = Array.isArray(err.steps) && err.steps.length
      ? `<ol style="margin:8px 0 0;padding-left:20px;color:var(--text-2);font-size:13.5px;line-height:1.9">${err.steps
          .map((s) => `<li>${escapeHtml(s)}</li>`)
          .join('')}</ol>`
      : '';
    $('#alertMsg').innerHTML = `${escapeHtml(err.message || '')}${err.hint ? `<br><br>${escapeHtml(err.hint)}` : ''}${steps}`;
    const link = $('#alertLink');
    if (err.actionUrl) { link.href = err.actionUrl; link.style.display = ''; } else { link.style.display = 'none'; }
    box.classList.add('show');
  }

  const escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

  /** 只接受 http(s) 链接，避免 javascript: 等伪协议 */
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '');
  const hostOf = (u) => {
    try { return new URL(u).host.replace(/^www\./, ''); } catch (e) { return '原文'; }
  };

  /* ---------------- 统计 ---------------- */
  function stats() {
    const catCount = new Map();
    const tagCount = new Map();
    const dayCount = new Map();
    let min = null, max = null;

    for (const it of state.items) {
      catCount.set(it.category, (catCount.get(it.category) || 0) + 1);
      for (const t of it.tags) tagCount.set(t, (tagCount.get(t) || 0) + 1);
      const d = dayKey(it.publishedAt);
      if (d) {
        dayCount.set(d, (dayCount.get(d) || 0) + 1);
        if (!min || d < min) min = d;
        if (!max || d > max) max = d;
      }
    }
    return {
      cats: [...catCount.entries()].sort((a, b) => b[1] - a[1]),
      tags: [...tagCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh')),
      days: [...dayCount.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      min, max,
    };
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    const s = stats();
    renderKpi(s);
    renderDonut(s);
    renderTags(s);
    renderDays(s);
    renderToolbar(s);
    renderList();
  }

  function renderKpi(s) {
    const days = s.days.length;
    const span = s.min && s.max ? (s.min === s.max ? s.min : `${s.min.slice(5)} ~ ${s.max.slice(5)}`) : '—';
    const kpis = [
      { k: '资讯总数', v: state.items.length, u: '条', c: '#818cf8' },
      { k: '覆盖分类', v: s.cats.length, u: '类', c: '#22d3ee' },
      { k: '内容标签', v: s.tags.length, u: '个', c: '#a855f7' },
      { k: '发布跨度', v: days, u: '天', c: '#10b981', extra: span },
    ];
    $('#kpis').innerHTML = kpis
      .map(
        (x) => `<div class="kpi" style="--c:${x.c}">
          <div class="k">${x.k}</div>
          <div class="v">${x.v}<small>${x.u}</small></div>
          ${x.extra ? `<div class="k" style="margin-top:4px">${x.extra}</div>` : ''}
        </div>`
      )
      .join('');
  }

  function renderDonut(s) {
    const total = state.items.length || 1;
    const R = 58, C = 2 * Math.PI * R;
    let offset = 0;
    const segs = s.cats
      .map(([name, n], i) => {
        const len = (n / total) * C;
        const seg = `<circle cx="75" cy="75" r="${R}" fill="none" stroke="${colorOf(name, i)}" stroke-width="22"
            stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
            stroke-linecap="butt"></circle>`;
        offset += len;
        return seg;
      })
      .join('');

    const legend = s.cats
      .map(([name, n], i) => {
        const off = state.cats.size && !state.cats.has(name) ? ' off' : '';
        return `<div class="legend-item${off}" data-cat="${escapeHtml(name)}">
          <span class="lg-swatch" style="background:${colorOf(name, i)}"></span>
          <span class="lg-name">${escapeHtml(name)}</span>
          <span class="lg-val"><b>${n}</b> · ${Math.round((n / total) * 100)}%</span>
        </div>`;
      })
      .join('');

    $('#donut').innerHTML = `<svg width="150" height="150" viewBox="0 0 150 150">
        <circle cx="75" cy="75" r="${R}" fill="none" stroke="#1f2531" stroke-width="22"></circle>${segs}
      </svg>
      <div class="center"><b>${state.items.length}</b><small>条资讯</small></div>`;
    $('#legend').innerHTML = legend;
  }

  function renderTags(s) {
    const top = s.tags.slice(0, 10);
    const max = top.length ? top[0][1] : 1;
    $('#tagBars').innerHTML = top
      .map(([name, n], i) => {
        const off = state.tags.size && !state.tags.has(name) ? ' opacity:.35;' : '';
        return `<div class="bar-row" data-tag="${escapeHtml(name)}" style="${off}">
          <span class="bl">${escapeHtml(name)}</span>
          <span class="bar-track"><span class="bar-fill" style="width:${(n / max) * 100}%;background:${colorOf(name, i)}"></span></span>
          <span class="bv">${n}</span>
        </div>`;
      })
      .join('');
  }

  function renderDays(s) {
    const max = s.days.length ? Math.max(...s.days.map((d) => d[1])) : 1;
    $('#dayBars').innerHTML = s.days.length
      ? s.days
          .map(
            ([d, n]) => `<div class="vbar">
              <span class="vl">${n}</span>
              <span class="col" style="height:${Math.max(6, (n / max) * 110)}px"></span>
              <span class="vt">${d.slice(5)}</span>
            </div>`
          )
          .join('')
      : '<div class="empty">暂无时间数据</div>';
  }

  function renderToolbar(s) {
    const cats = s.cats.map(([name, n]) => {
      const on = state.cats.has(name);
      return `<span class="chip${on ? ' on' : ''}" data-cat="${escapeHtml(name)}">${escapeHtml(name)}<span class="n">${n}</span></span>`;
    });
    const tags = s.tags.slice(0, 18).map(([name, n]) => {
      const on = state.tags.has(name);
      return `<span class="chip${on ? ' on' : ''}" data-tag="${escapeHtml(name)}">${escapeHtml(name)}<span class="n">${n}</span></span>`;
    });
    $('#catChips').innerHTML = cats.join('') || '<span class="chip">无</span>';
    $('#tagChips').innerHTML = tags.join('') || '<span class="chip">无</span>';
  }

  function filtered() {
    const q = state.q.trim().toLowerCase();
    return state.items.filter((it) => {
      if (state.cats.size && !state.cats.has(it.category)) return false;
      if (state.tags.size && ![...state.tags].every((t) => it.tags.includes(t))) return false;
      if (!q) return true;
      return (
        (it.title || '').toLowerCase().includes(q) ||
        (it.summary || '').toLowerCase().includes(q) ||
        (it.analysis || '').toLowerCase().includes(q) ||
        (it.category || '').toLowerCase().includes(q) ||
        (it.tags || []).join(' ').toLowerCase().includes(q)
      );
    });
  }

  function renderList() {
    const list = filtered();
    const grid = $('#grid');
    if (!list.length) {
      grid.innerHTML = '<div class="empty">没有符合条件的资讯，试试调整筛选条件</div>';
      $('#resultCount').textContent = '0 条';
      return;
    }
    $('#resultCount').textContent = `${list.length} / ${state.items.length} 条`;
    grid.innerHTML = list
      .map((it) => {
        const c = colorOf(it.category, 0);
        const tags = it.tags.map((t) => `<span class="tag" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</span>`).join('');
        const url = safeUrl(it.url);
        const title = url
          ? `<h3><a class="tlink" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(url)}">${escapeHtml(it.title)}</a></h3>`
          : `<h3>${escapeHtml(it.title)}</h3>`;
        const link = url
          ? `<a class="go" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">原文 · ${escapeHtml(hostOf(url))} →</a>`
          : '<span class="go nolink">原文链接待补</span>';
        return `<article class="item" style="--c:${c}">
          <div class="row"><span class="cat">${escapeHtml(it.category)}</span><span class="time">${fmtTime(it.publishedAt)}</span></div>
          ${title}
          ${it.summary ? `<p class="sum">${escapeHtml(it.summary)}</p>` : ''}
          ${it.analysis ? `<div class="why"><b>为什么关键</b>${escapeHtml(it.analysis)}</div>` : ''}
          <div class="foot">${tags}${link}</div>
        </article>`;
      })
      .join('');
  }

  function renderEmpty() {
    $('#grid').innerHTML = '<div class="empty">暂无数据</div>';
    $('#resultCount').textContent = '0 条';
  }

  /* ---------------- 交互 ---------------- */
  function toggle(set, value) {
    if (set.has(value)) set.delete(value);
    else set.add(value);
  }

  document.addEventListener('click', (e) => {
    const catEl = e.target.closest('[data-cat]');
    const tagEl = e.target.closest('[data-tag]');
    if (catEl) {
      toggle(state.cats, catEl.dataset.cat);
      render();
      return;
    }
    if (tagEl) {
      toggle(state.tags, tagEl.dataset.tag);
      render();
    }
  });

  $('#search').addEventListener('input', (e) => {
    state.q = e.target.value;
    renderList();
  });

  $('#reset').addEventListener('click', () => {
    state.cats.clear();
    state.tags.clear();
    state.q = '';
    $('#search').value = '';
    render();
  });

  $('#refreshBtn').addEventListener('click', load);

  load();
})();
