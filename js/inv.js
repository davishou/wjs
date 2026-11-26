// 庫存系統（2026-11-26，使用者決定的做法）：
//   起點 = 手上資料開始的那天（銷售、進貨兩邊都有資料的第一天），那天以前當作 0；盤點過的就從盤點數量重新算。
//   庫存 = 進貨 − 退回工廠 − 出貨 + 客人退貨（＋盤點調整），依「商品代號（款號＋尺寸）× 顏色」。
//   金額 = 最近一次的進貨價（每件）；庫齡 = 先進先出（賣掉的是最早進的，所以剩下的是最近幾批）。
//   一個倉，沒有倉庫欄位。每家工廠交貨天數不一定，分開設定（S.meta.inv.lead）。
//   盤點：S.meta.inv.counts = [{ id, d 民國 yyymmdd, k 商品代號\u0001顏色, q 盤點數量, b 當時帳上 }]，跟著資料一起加密。
(function (root) {
  'use strict';
  const SEP = '\u0001';
  const EM = () => root.EngineMeta;
  const T_ORDER = { in: 0, ret: 1, bk: 2, out: 3, cnt: 9 }; // 同一天：先進貨、客人退貨，再出貨；盤點算在當天最後
  const DEF = { lead: 30, buffer: 14, cover: 30 };
  const AGE = [[90, '3 個月內'], [180, '3～6 個月'], [365, '6 個月～1 年'], [Infinity, '超過 1 年']];

  function settings(meta) {
    const m = (meta && meta.inv) || {};
    return { counts: m.counts || [], lead: m.lead || {}, defLead: m.defLead || DEF.lead, buffer: m.buffer == null ? DEF.buffer : m.buffer, cover: m.cover || DEF.cover };
  }

  // 建立庫存：E = 銷售 Engine、BE = 進貨 BuyEngine
  function build(E, BE, meta) {
    const st = settings(meta);
    const ds = E.ds, dn = EM().dayNum;
    const keys = new Map(); // k → { k, sku, color, ev: [] }
    const getK = (sku, color) => {
      sku = String(sku || '').trim(); color = String(color || '').trim();
      const k = sku + SEP + color; let o = keys.get(k);
      if (!o) keys.set(k, (o = { k, sku, color, ev: [] }));
      return o;
    };
    // 銷售：出貨（src 0）、客人退貨（src 1）
    const sk = ds.str.sku, co = ds.str.color, dt = ds.num.date, ym = ds.num.ym, sold = ds.num.sold;
    let sMin = Infinity;
    for (let i = 0; i < ds.n; i++) {
      const q = sold[i]; if (!q) continue;
      const d = (dt && dt[i]) || ym[i] * 100 + 1; if (d < sMin) sMin = d;
      getK(sk.dict[sk.codes[i]], co.dict[co.codes[i]]).ev.push({ d, t: ds.src[i] ? 'ret' : 'out', q });
    }
    // 進貨：進貨（src 0）、退回工廠（src 1）
    let bMin = Infinity;
    const c = BE.c;
    for (let i = 0; i < BE.n; i++) {
      const q = BE.pcs[i]; if (!q) continue;
      const d = c.date[i] || BE.ym[i] * 100 + 1; if (d < bMin) bMin = d;
      const o = getK(c.sku[i], c.color[i]);
      o.vend = o.vend || c.vend[i];
      if (!o.style) { o.style = BE.style[i]; o.size = BE.size[i]; o.big = BE.big[i]; o.cat = BE.cat[i]; }
      o.ev.push({ d, t: BE.src[i] ? 'bk' : 'in', q, cost: c.amt[i] / q, vend: c.vend[i] });
    }
    const start = Math.max(sMin, bMin);
    st.counts.forEach((x) => { const o = keys.get(x.k); if (o) o.ev.push({ d: x.d, t: 'cnt', q: +x.q || 0, id: x.id }); });
    // 款號、尺寸、類別：沒有進貨的用銷售的
    const stD = ds.str.style, szD = ds.str.size, catD = ds.str.cat, bigD = ds.str.big;
    const skuInfo = new Map();
    for (let i = 0; i < ds.n; i++) { const s = sk.dict[sk.codes[i]]; if (!skuInfo.has(s)) skuInfo.set(s, [stD.dict[stD.codes[i]], szD.dict[szD.codes[i]], bigD.dict[bigD.codes[i]], catD.dict[catD.codes[i]]]); }
    const refD = Math.max(E.maxDate || 0, BE.maxDate || 0) || Math.max(E.maxYm, BE.maxYm) * 100 + 28;
    const R = dn(refD), from90 = R - 90;
    const list = [];
    const styleCost = new Map();
    for (const o of keys.values()) {
      if (!o.style) { const si = skuInfo.get(o.sku) || [root.Dataset.splitSku(o.sku)[0], root.Dataset.splitSku(o.sku)[1] || '（無尺寸）', '未分類', '']; [o.style, o.size, o.big, o.cat] = si; }
      o.ev = o.ev.filter((e) => e.t === 'cnt' || e.d >= start).sort((a, b) => a.d - b.d || T_ORDER[a.t] - T_ORDER[b.t]);
      let q = 0, lots = [], cntD = 0, cntQ = null, lastCost = null, lastInD = 0, lastOutD = 0, s90 = 0, adj = 0, inQ = 0, outQ = 0;
      for (const e of o.ev) {
        if (e.t === 'cnt') { e.diff = e.q - q; adj += e.diff; q = e.q; cntD = e.d; cntQ = e.q; lots = []; continue; }
        const s = e.t === 'in' || e.t === 'ret' ? 1 : -1;
        q += s * e.q;
        if (e.t === 'in') { lots.push({ d: e.d, q: e.q }); lastCost = e.cost; lastInD = e.d; o.vend = e.vend; inQ += e.q; }
        if (e.t === 'out') { lastOutD = e.d; outQ += e.q; }
        if ((e.t === 'out' || e.t === 'ret') && dn(e.d) > from90) s90 += e.t === 'out' ? e.q : -e.q;
      }
      // 先進先出：剩下的貨是最近進的那幾批
      const ages = [0, 0, 0, 0]; let left = q, oldest = null;
      for (let j = lots.length - 1; j >= 0 && left > 0; j--) {
        const take = Math.min(left, lots[j].q); left -= take;
        const a = R - dn(lots[j].d); oldest = a; ages[AGE.findIndex(([m]) => a <= m)] += take;
      }
      if (left > 0) { const base = cntD || start, a = Math.max(0, R - dn(base)); oldest = a; ages[AGE.findIndex(([m]) => a <= m)] += left; }
      Object.assign(o, { q, lastCost, lastInD, lastOutD, s90, cntD, cntQ, adj, inQ, outQ, ages, oldest: q > 0 ? oldest : null });
      if (lastCost != null) { const sc = styleCost.get(o.style); if (!sc || lastInD >= sc.d) styleCost.set(o.style, { d: lastInD, c: lastCost }); }
      list.push(o);
    }
    for (const o of list) {
      o.cost = o.lastCost != null ? o.lastCost : (styleCost.get(o.style) || {}).c ?? null;
      o.costGuess = o.lastCost == null && o.cost != null;
      o.val = o.q > 0 && o.cost != null ? o.q * o.cost : 0;
      o.speed = o.s90 > 0 ? o.s90 / 90 : 0; // 每天賣幾件
      o.days = o.speed ? Math.max(0, o.q) / o.speed : null; // 還能賣幾天
      const lead = (o.vend && st.lead[o.vend]) || st.defLead;
      o.lead = lead;
      o.need = o.speed ? o.speed * (lead + st.buffer) : 0;
      o.low = o.speed > 0 && o.q < o.need;
      o.suggest = o.low ? Math.max(12, Math.ceil((o.speed * (lead + st.buffer + st.cover) - Math.max(0, o.q)) / 12) * 12) : 0; // 補到能賣（交貨＋緩衝＋一個月），以打（12 件）為單位
    }
    return { list, keys, start, refD, st, vname: BE.vname, vendLabel: (v) => BE.vendLabel(v) };
  }

  // 依款號合計
  function byStyle(list) {
    const m = new Map();
    for (const o of list) {
      let a = m.get(o.style);
      if (!a) m.set(o.style, (a = { style: o.style, big: o.big, cat: o.cat, vend: o.vend, q: 0, val: 0, s90: 0, neg: 0, items: [], cntD: 0, uncounted: 0, low: 0, ages: [0, 0, 0, 0], oldest: null, lastOutD: 0 }));
      a.q += o.q; a.val += o.val; a.s90 += o.s90; a.items.push(o); if (o.q < 0) a.neg++; if (o.low) a.low++;
      if (o.cntD > a.cntD) a.cntD = o.cntD; if (!o.cntD) a.uncounted++;
      o.ages.forEach((x, i) => { a.ages[i] += x; });
      if (o.oldest != null && (a.oldest == null || o.oldest > a.oldest)) a.oldest = o.oldest;
      if (o.lastOutD > a.lastOutD) a.lastOutD = o.lastOutD;
      if (!a.vend && o.vend) a.vend = o.vend;
    }
    for (const a of m.values()) a.days = a.s90 > 0 ? Math.max(0, a.q) / (a.s90 / 90) : null;
    return [...m.values()];
  }

  // 每個月的進銷存（月初、進貨、退回工廠、出貨、客人退貨、盤點調整、月底）
  function monthly(I, list) {
    const m = new Map();
    const get = (ym) => { let a = m.get(ym); if (!a) m.set(ym, (a = { ym, in: 0, bk: 0, out: 0, ret: 0, adj: 0 })); return a; };
    for (const o of list) for (const e of o.ev) { const a = get(Math.floor(e.d / 100)); if (e.t === 'cnt') a.adj += e.diff || 0; else a[e.t] += e.q; }
    const yms = [...m.keys()].sort((a, b) => a - b);
    let open = 0;
    return yms.map((ym) => { const a = m.get(ym); a.open = open; a.close = open + a.in - a.bk - a.out + a.ret + a.adj; open = a.close; return a; });
  }

  // ---------- 畫面 ----------
  const TABS = [['now', '即時庫存'], ['flow', '進銷存'], ['low', '補貨提醒'], ['age', '庫齡與滯銷'], ['count', '盤點'], ['set', '交貨天數']];
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6 2.6 6.4v11.2L12 22.4l9.4-4.8V6.4zm0 2.3 6.6 3.4-2.5 1.3-6.6-3.4zM5 7.3l6.6 3.4v8.9L5 16.2zm8.4 12.3v-8.9l2.4-1.2v3.2l2.4-1.2V8.3L19 8v8.2z"/></svg>';

  function render(X) {
    const { S, $, esc } = X;
    const el = $('#view-inv');
    const I = X.inv();
    const tab = (S.inv = S.inv || { tab: 'now', q: '', big: '' }).tab;
    const head = `<div class="view-head plan-head"><span class="plan-ic">${ICON}</span><div><h1>庫存系統</h1>
      <p class="sub">${I ? `從 ${EM().dayLabel(I.start)} 開始算（手上資料開始的那天，那天以前當作 0；盤點過的從盤點數量重新算），算到 ${EM().dayLabel(I.refD)}。一個倉。金額用最近一次的進貨價。` : '進貨、出貨相減算出來的庫存。'}</p></div></div>`;
    if (!I) {
      el.innerHTML = head + `<div class="panel"><p class="empty">${S.E ? '還沒有廠商進貨資料。' : '還沒有資料。'}庫存要用「銷售分析」的出貨、退貨，加上「進貨分析」的進貨、退回工廠才算得出來。到「資料與設定」匯入 ${S.E ? 'JMSINC、JMSIBK' : 'JMSSAL、JMSSBK、JMSINC、JMSIBK'}。</p><p><button class="btn primary" data-go="data">到資料與設定</button></p></div>`;
      el.onclick = (e) => { const b = e.target.closest('[data-go]'); if (b) X.go(b.dataset.go); };
      return;
    }
    const bigs = [...new Set(I.list.map((o) => o.big))].sort();
    el.innerHTML = head + `<div class="seg inv-tabs" role="tablist">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${['now', 'flow', 'low', 'age'].includes(tab) ? `<div class="toolbar"><input type="search" id="ivQ" placeholder="搜尋款號、類別或廠商" value="${esc(S.inv.q)}">
        <select id="ivBig"><option value="">全部大類</option>${bigs.map((b) => `<option ${b === S.inv.big ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></div>` : ''}
      <div id="ivBody"></div>`;
    el.onclick = (e) => { const b = e.target.closest('[data-tab]'); if (b) { S.inv.tab = b.dataset.tab; render(X); } };
    const q = $('#ivQ');
    if (q) { let t; q.oninput = () => { clearTimeout(t); t = setTimeout(() => { S.inv.q = q.value.trim(); body(); }, 200); }; $('#ivBig').onchange = (e) => { S.inv.big = e.target.value; body(); }; }
    const body = () => ({ now: tNow, flow: tFlow, low: tLow, age: tAge, count: tCount, set: tSet })[tab](X, I, $('#ivBody'), filtered(X, I));
    body();
  }
  function filtered(X, I) {
    const { q, big } = X.S.inv, s = (q || '').toLowerCase();
    return I.list.filter((o) => (!big || o.big === big) && (!s || (o.style + ' ' + o.sku + ' ' + o.cat + ' ' + (o.vend ? I.vendLabel(o.vend) : '')).toLowerCase().includes(s)));
  }
  const dayL = (d) => (d ? EM().dayLabel(d) : '—');
  const daysCell = (X, v, warn) => (v == null ? '<span class="muted">沒在賣</span>' : `<span class="${warn ? 'bad' : ''}">${X.nf0.format(Math.round(v))} 天</span>`);

  // ===== 即時庫存 =====
  function tNow(X, I, el, list) {
    const { fmt, nf0, esc, Charts, S } = X;
    const st = byStyle(list);
    const pos = list.filter((o) => o.q > 0), neg = list.filter((o) => o.q < 0);
    const T = { q: pos.reduce((t, o) => t + o.q, 0), val: list.reduce((t, o) => t + o.val, 0) };
    const counted = st.filter((a) => a.cntD).length, noCost = pos.filter((o) => o.cost == null).length;
    el.innerHTML = X.kpiHtml([
      { k: '庫存件數', v: nf0.format(T.q), d: `${nf0.format(st.filter((a) => a.q > 0).length)} 個款號有庫存` },
      { k: '庫存金額', v: fmt.big(T.val), d: '最近一次的進貨價' + (noCost ? `；${nf0.format(noCost)} 項沒有進價` : '') },
      { k: '帳上負數', v: neg.length ? `<span class="bad">${nf0.format(neg.length)} 項</span>` : '<span class="ok">0 項</span>', d: '起點前就有的貨，盤點後就會正確' },
      { k: '盤點過的款號', v: `${nf0.format(counted)} / ${nf0.format(st.length)}`, d: '到「盤點」輸入' },
    ]) + `<div class="grid2"><div class="panel"><div class="panel-head"><h2>庫存金額最多的款號</h2></div><div id="ivTop"></div></div>
        <div class="panel"><div class="panel-head"><h2>各大類的庫存金額</h2></div><div id="ivBigC"></div></div></div>
      <div class="panel"><div class="panel-head"><h2>款號列表</h2><button class="btn" id="ivCsv">匯出 CSV</button></div><p class="hint">點一列看每個尺寸、顏色。「帳上負數」是起點以前就有的貨（資料裡沒有它的進貨），盤點一次就會變正確。</p><div class="table-wrap" id="ivTable"></div></div>`;
    const top = st.filter((a) => a.val > 0).sort((a, b) => b.val - a.val).slice(0, 15);
    Charts.hbars(X.$('#ivTop'), { rows: top.map((a) => ({ label: a.style, value: a.val, cls: X.colorOf('big', a.big), s: a.style, note: `${nf0.format(a.q)} 件` })), fmt: fmt.big, limit: 15, onClick: (x) => openStyle(X, I, x.s) });
    const bg = new Map(); pos.forEach((o) => bg.set(o.big, (bg.get(o.big) || 0) + o.val));
    Charts.donut(X.$('#ivBigC'), { items: [...bg.entries()].filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: v, cls: X.colorOf('big', k) })), fmt: fmt.big });
    S.inv.sort = S.inv.sort || { key: 'val', dir: -1 };
    const cols = [{ key: 'style', label: '款號' }, { key: 'cat', label: '類別' }, { key: 'vend', label: '廠商', render: (a) => esc(a.vend ? I.vendLabel(a.vend) : '—') },
      { key: 'q', label: '庫存件數', n: 1, render: (a) => `<span class="${a.q < 0 ? 'bad' : ''}">${fmt.int(a.q)}</span>${a.neg ? ` <span class="tag bad">${a.neg} 項負數</span>` : ''}` },
      { key: 'val', label: '金額', n: 1, fmt: 'money' }, { key: 's90', label: '近 90 天賣出', n: 1, fmt: 'int' },
      { key: 'days', label: '還能賣幾天', n: 1, render: (a) => daysCell(X, a.days, a.days != null && a.days < 30) },
      { key: 'cntD', label: '最後盤點', render: (a) => (a.cntD ? dayL(a.cntD) : '<span class="muted">未盤點</span>') }];
    const rows = X.sortRows(st.filter((a) => a.q || a.s90), S.inv.sort);
    X.table(X.$('#ivTable'), cols, rows, { sort: S.inv.sort, onSort: (k) => { S.inv.sort = X.toggleSort(S.inv.sort, k); tNow(X, I, el, list); }, onRow: (a) => openStyle(X, I, a.style), empty: '沒有符合的款號' });
    X.$('#ivCsv').onclick = () => X.downloadCsv('庫存.csv', ['款號', '尺寸', '顏色', '商品代號', '類別', '大類', '廠商', '庫存件數', '每件進價', '金額', '近90天賣出', '最後盤點'],
      list.filter((o) => o.q || o.s90).map((o) => [o.style, o.size, o.color, o.sku, o.cat, o.big, o.vend ? I.vendLabel(o.vend) : '', o.q, o.cost == null ? '' : Math.round(o.cost * 100) / 100, Math.round(o.val), o.s90, o.cntD ? dayL(o.cntD) : '']));
    window.__inv = { q: T.q, val: Math.round(T.val), neg: neg.length, styles: st.length, start: I.start }; // 測試用
  }

  function sizeSort(a, b) { const r = root.Dataset.sizeRank; return (r(a) - r(b)) || String(a).localeCompare(String(b), 'zh-Hant', { numeric: true }); }
  function grid(X, items, cell) {
    const sizes = [...new Set(items.map((o) => o.size))].sort(sizeSort), colors = [...new Set(items.map((o) => o.color))].sort();
    const at = new Map(items.map((o) => [o.size + SEP + o.color, o]));
    return `<div class="table-wrap"><table class="dt inv-grid"><thead><tr><th>尺寸 ＼ 顏色</th>${colors.map((c) => `<th class="n">${X.esc(c || '（無）')}</th>`).join('')}</tr></thead><tbody>
      ${sizes.map((s) => `<tr><th>${X.esc(s)}</th>${colors.map((c) => `<td class="n">${at.has(s + SEP + c) ? cell(at.get(s + SEP + c)) : ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function openStyle(X, I, style) {
    const { fmt, esc } = X;
    const items = I.list.filter((o) => o.style === style);
    const a = byStyle(items)[0]; if (!a) return;
    const ev = items.flatMap((o) => o.ev.map((e) => ({ ...e, o }))).sort((x, y) => y.d - x.d).slice(0, 60);
    const TN = { in: '進貨', bk: '退回工廠', out: '出貨', ret: '客人退貨', cnt: '盤點' };
    X.openDrawer(`款號 ${style}`, `${a.cat || ''}・${a.vend ? I.vendLabel(a.vend) : '沒有進貨紀錄'}`, X.kpiHtml([
      { k: '庫存件數', v: fmt.int(a.q) }, { k: '金額', v: fmt.big(a.val) }, { k: '近 90 天賣出', v: fmt.int(a.s90) }, { k: '還能賣', v: a.days == null ? '—' : Math.round(a.days) + ' 天' }]) +
      `<h3>每個尺寸、顏色的庫存</h3>${grid(X, items, (o) => `<span class="${o.q < 0 ? 'bad' : ''}">${fmt.int(o.q)}</span>${o.cntD ? '<small class="muted"> 盤</small>' : ''}`)}
      <h3>最近的進出（${ev.length} 筆）</h3><div class="table-wrap"><table class="dt"><thead><tr><th>日期</th><th>種類</th><th>尺寸</th><th>顏色</th><th class="n">件數</th></tr></thead><tbody>
      ${ev.map((e) => `<tr><td>${dayL(e.d)}</td><td>${TN[e.t]}</td><td>${esc(e.o.size)}</td><td>${esc(e.o.color)}</td><td class="n">${e.t === 'cnt' ? `${fmt.int(e.q)}（差 ${fmt.int(e.diff || 0)}）` : (e.t === 'in' || e.t === 'ret' ? '+' : '−') + fmt.int(e.q)}</td></tr>`).join('')}</tbody></table></div>`);
  }

  // ===== 進銷存 =====
  function tFlow(X, I, el, list) {
    const { fmt, Charts } = X;
    const M = monthly(I, list);
    const last = M.slice(-24);
    el.innerHTML = `<div class="panel"><div class="panel-head"><h2>每月進貨、出貨和月底庫存（件）</h2></div><p class="hint">長條：進貨（紅）、出貨（藍）；線：月底庫存。跟著上面的搜尋和大類。</p><div class="chart" id="ivFlowC"></div></div>
      <div class="panel"><div class="panel-head"><h2>進銷存表（件）</h2><button class="btn" id="ivFlowCsv">匯出 CSV</button></div><p class="hint">月底 = 月初 + 進貨 − 退回工廠 − 出貨 + 客人退貨 + 盤點調整。第一個月的月初是 0（起點）。</p><div class="table-wrap" id="ivFlowT"></div></div>`;
    Charts.render(X.$('#ivFlowC'), { type: 'combo', labels: last.map((m) => EM().ymLabel(m.ym)), series: [
      { name: '進貨', kind: 'bar', cls: 'total-red', values: last.map((m) => m.in - m.bk) }, { name: '出貨', kind: 'bar', cls: 'total', values: last.map((m) => m.out - m.ret) },
      { name: '月底庫存', kind: 'line', cls: 'c4', values: last.map((m) => m.close) }], fmt: fmt.int, axisFmt: fmt.axis, title: '每月進銷存' });
    const cols = [{ key: 'ym', label: '月份', render: (m) => EM().ymLabel(m.ym) }, { key: 'open', label: '月初', n: 1, fmt: 'int' }, { key: 'in', label: '進貨', n: 1, fmt: 'int' }, { key: 'bk', label: '退回工廠', n: 1, fmt: 'int' },
      { key: 'out', label: '出貨', n: 1, fmt: 'int' }, { key: 'ret', label: '客人退貨', n: 1, fmt: 'int' }, { key: 'adj', label: '盤點調整', n: 1, fmt: 'int' }, { key: 'close', label: '月底', n: 1, render: (m) => `<b>${fmt.int(m.close)}</b>` }];
    X.table(X.$('#ivFlowT'), cols, M.slice().reverse());
    X.$('#ivFlowCsv').onclick = () => X.downloadCsv('進銷存.csv', cols.map((c) => c.label), M.map((m) => cols.map((c) => (c.key === 'ym' ? EM().ymLabel(m.ym) : m[c.key]))));
    window.__invFlow = M.length ? M[M.length - 1].close : 0;
  }

  // ===== 補貨提醒 =====
  function tLow(X, I, el, list) {
    const { fmt, esc, nf0, S } = X;
    const low = list.filter((o) => o.low).sort((a, b) => (a.days ?? 0) - (b.days ?? 0));
    el.innerHTML = `<div class="panel"><div class="panel-head"><h2>該補貨了（${nf0.format(low.length)} 項）</h2><button class="btn" id="ivLowCsv">匯出 CSV</button></div>
      <p class="hint">用近 90 天的賣出速度，算「還能賣幾天」。少於「工廠交貨天數 + 緩衝 ${I.st.buffer} 天」就列出來。建議補貨量 = 補到能賣到貨後再一個月（${I.st.cover} 天），以打（12 件）為單位。交貨天數在「交貨天數」分頁改。</p>
      <div class="table-wrap" id="ivLowT"></div></div>`;
    S.inv.lsort = S.inv.lsort || { key: 'days', dir: 1 };
    const cols = [{ key: 'style', label: '款號' }, { key: 'size', label: '尺寸' }, { key: 'color', label: '顏色' }, { key: 'vend', label: '廠商', render: (o) => esc(o.vend ? I.vendLabel(o.vend) : '—') },
      { key: 'q', label: '庫存', n: 1, render: (o) => `<span class="${o.q <= 0 ? 'bad' : ''}">${fmt.int(o.q)}</span>` }, { key: 's90', label: '近 90 天賣出', n: 1, fmt: 'int' },
      { key: 'days', label: '還能賣', n: 1, render: (o) => daysCell(X, o.days, true) }, { key: 'lead', label: '交貨天數', n: 1, render: (o) => o.lead + ' 天' }, { key: 'suggest', label: '建議補', n: 1, render: (o) => `<b>${fmt.int(o.suggest)}</b> 件` }];
    X.table(X.$('#ivLowT'), cols, X.sortRows(low, S.inv.lsort), { limit: 50, sort: S.inv.lsort, onSort: (k) => { S.inv.lsort = X.toggleSort(S.inv.lsort, k); tLow(X, I, el, list); }, onRow: (o) => openStyle(X, I, o.style), empty: '目前沒有要補貨的。' });
    X.$('#ivLowCsv').onclick = () => X.downloadCsv('補貨提醒.csv', ['款號', '尺寸', '顏色', '商品代號', '廠商', '庫存', '近90天賣出', '還能賣幾天', '交貨天數', '建議補貨件數'],
      low.map((o) => [o.style, o.size, o.color, o.sku, o.vend ? I.vendLabel(o.vend) : '', o.q, o.s90, o.days == null ? '' : Math.round(o.days), o.lead, o.suggest]));
    window.__invLow = low.length;
  }

  // ===== 庫齡與滯銷 =====
  function tAge(X, I, el, list) {
    const { fmt, nf0, esc, Charts, S } = X;
    const st = byStyle(list).filter((a) => a.q > 0);
    const val = [0, 0, 0, 0];
    list.forEach((o) => { if (o.q > 0 && o.cost != null) o.ages.forEach((x, i) => { val[i] += x * o.cost; }); });
    const slow = st.filter((a) => a.s90 <= 0);
    el.innerHTML = `<div class="grid2"><div class="panel"><div class="panel-head"><h2>庫存放多久了（金額）</h2></div><p class="hint">先進先出：賣掉的算最早進的那批，剩下的是最近進的那幾批。起點以前就有的、或盤點過的，從起點／盤點那天算起。</p><div class="chart" id="ivAgeC"></div></div>
      <div class="panel"><div class="panel-head"><h2>滯銷</h2></div><p class="hint">有庫存、但近 90 天沒賣出（或退回比賣出多）的款號：<b>${nf0.format(slow.length)}</b> 個，金額 <b>${fmt.big(slow.reduce((t, a) => t + a.val, 0))}</b>。</p><div class="table-wrap" id="ivSlowT"></div></div></div>
      <div class="panel"><div class="panel-head"><h2>放超過 180 天的款號</h2></div><div class="table-wrap" id="ivOldT"></div></div>`;
    Charts.render(X.$('#ivAgeC'), { type: 'bar', labels: AGE.map((x) => x[1]), series: [{ name: '金額', cls: 'c4', values: val }], fmt: fmt.money, axisFmt: fmt.axis, title: '庫齡' });
    const cols = [{ key: 'style', label: '款號' }, { key: 'cat', label: '類別' }, { key: 'q', label: '庫存', n: 1, fmt: 'int' }, { key: 'val', label: '金額', n: 1, fmt: 'money' },
      { key: 'oldest', label: '最久放了', n: 1, render: (a) => (a.oldest == null ? '—' : nf0.format(a.oldest) + ' 天') }, { key: 'lastOutD', label: '最後出貨', render: (a) => dayL(a.lastOutD) }];
    X.table(X.$('#ivSlowT'), cols, slow.sort((a, b) => b.val - a.val), { limit: 30, onRow: (a) => openStyle(X, I, a.style), empty: '沒有滯銷的款號。' });
    const old = st.map((a) => ({ ...a, old: a.ages[2] + a.ages[3] })).filter((a) => a.old > 0).sort((a, b) => b.old - a.old);
    X.table(X.$('#ivOldT'), [{ key: 'style', label: '款號' }, { key: 'cat', label: '類別' }, { key: 'vend', label: '廠商', render: (a) => esc(a.vend ? I.vendLabel(a.vend) : '—') }, { key: 'q', label: '庫存', n: 1, fmt: 'int' },
      { key: 'old', label: '超過 180 天的件數', n: 1, fmt: 'int' }, { key: 's90', label: '近 90 天賣出', n: 1, fmt: 'int' }, { key: 'oldest', label: '最久放了', n: 1, render: (a) => nf0.format(a.oldest) + ' 天' }],
    old, { limit: 50, onRow: (a) => openStyle(X, I, a.style), empty: '沒有放超過 180 天的。' });
    window.__invAge = { slow: slow.length, old: old.length };
  }

  // ===== 盤點 =====
  const todayRoc = () => { const n = new Date(); return (n.getFullYear() - 1911) * 10000 + (n.getMonth() + 1) * 100 + n.getDate(); };
  function parseRoc(t) { const m = String(t || '').replace(/\s/g, '').match(/^(\d{2,3})[/.\-年]?(\d{1,2})[/.\-月]?(\d{1,2})日?$/); if (!m) return 0; const d = +m[1] * 10000 + +m[2] * 100 + +m[3]; return +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31 ? d : 0; }
  function tCount(X, I, el) {
    const { S, esc, fmt, nf0 } = X;
    const C = (S.invC = S.invC || { style: '', d: todayRoc() });
    const styles = [...new Set(I.list.map((o) => o.style))].sort((a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true }));
    const items = C.style ? I.list.filter((o) => o.style === C.style) : [];
    const hist = (I.st.counts || []).slice().sort((a, b) => b.d - a.d || (b.id > a.id ? 1 : -1));
    el.innerHTML = `<div class="panel"><div class="panel-head"><h2>輸入盤點</h2></div>
        <p class="hint">一次盤一個款號就好，不用全部一起盤。輸入實際點到的件數（沒點的格子空著）；確認後，那幾格就從這個數字重新開始算（算在那天營業結束後）。</p>
        <div class="toolbar"><label class="inline">款號 <input id="icStyle" list="icStyles" value="${esc(C.style)}" placeholder="打款號" autocomplete="off"></label><datalist id="icStyles">${styles.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
          <label class="inline">盤點日期 <input id="icDate" value="${esc(EM().dayLabel(C.d))}" size="10" inputmode="numeric"></label></div>
        <div id="icGrid">${C.style ? (items.length ? grid(X, items, (o) => `<div class="ic-cell"><small class="muted">帳上 ${fmt.int(o.q)}</small><input type="number" inputmode="numeric" min="0" data-k="${esc(o.k)}" placeholder="點到"></div>`) +
          '<p><button class="btn primary" id="icSave">確認盤點</button> <span class="muted" id="icMsg"></span></p>' : `<p class="empty">找不到款號 ${esc(C.style)}。</p>`) : '<p class="empty">先打款號。</p>'}</div></div>
      <div class="panel"><div class="panel-head"><h2>盤點紀錄（${nf0.format(hist.length)} 筆）</h2></div><p class="hint">按「刪除」= 這筆盤點不算，回到原本算的數字。</p><div class="table-wrap" id="icHist"></div></div>`;
    const sIn = X.$('#icStyle');
    sIn.onchange = () => { C.style = sIn.value.trim(); tCount(X, I, el); };
    X.$('#icDate').onchange = (e) => { const d = parseRoc(e.target.value); if (d) C.d = d; else { X.toast('日期請寫成 115/11/26'); e.target.value = EM().dayLabel(C.d); } };
    const save = X.$('#icSave');
    if (save) save.onclick = async () => {
      const ins = [...el.querySelectorAll('#icGrid input[data-k]')].filter((x) => x.value !== '');
      if (!ins.length) { X.toast('還沒有輸入任何數量'); return; }
      const d = parseRoc(X.$('#icDate').value); if (!d) { X.toast('日期請寫成 115/11/26'); return; }
      if (d > todayRoc()) { X.toast('盤點日期不能是未來'); return; }
      const byK = new Map(items.map((o) => [o.k, o]));
      let diff = 0;
      const add = ins.map((x) => { const o = byK.get(x.dataset.k), q = Math.max(0, Math.round(+x.value || 0)); diff += q - o.q; return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), d, k: o.k, q, b: o.q }; });
      // 同一天同一格只留最新的一筆
      const keep = (I.st.counts || []).filter((c) => !add.some((a) => a.k === c.k && a.d === c.d));
      await X.saveInv({ counts: keep.concat(add) });
      X.toast(`已記錄 ${add.length} 格，和帳上差 ${diff > 0 ? '+' : ''}${nf0.format(diff)} 件`);
      X.rerender();
    };
    const label = (k) => { const [sku, color] = k.split(SEP); return [sku, color]; };
    X.table(X.$('#icHist'), [{ key: 'd', label: '日期', render: (c) => dayL(c.d) }, { key: 'k', label: '商品代號', render: (c) => esc(label(c.k)[0]) }, { key: 'c', label: '顏色', render: (c) => esc(label(c.k)[1]) },
      { key: 'b', label: '當時帳上', n: 1, fmt: 'int' }, { key: 'q', label: '點到', n: 1, fmt: 'int' }, { key: 'df', label: '差', n: 1, render: (c) => { const v = c.q - (c.b || 0); return `<span class="${v < 0 ? 'bad' : ''}">${v > 0 ? '+' : ''}${fmt.int(v)}</span>`; } },
      { key: 'x', label: '', render: (c) => `<button class="btn sm" data-del="${esc(c.id)}">刪除</button>` }], hist, { limit: 50, empty: '還沒有盤點過。' });
    X.$('#icHist').onclick = async (e) => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      await X.saveInv({ counts: I.st.counts.filter((c) => c.id !== b.dataset.del) }); X.toast('已刪除這筆盤點'); X.rerender();
    };
  }

  // ===== 交貨天數 =====
  function tSet(X, I, el) {
    const { esc, nf0 } = X;
    const st = I.st;
    const vends = [...I.vname.keys()].sort((a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true }));
    const nItems = new Map(); I.list.forEach((o) => { if (o.vend) nItems.set(o.vend, (nItems.get(o.vend) || 0) + 1); });
    el.innerHTML = `<div class="panel"><div class="panel-head"><h2>補貨的設定</h2></div>
        <div class="toolbar"><label class="inline">沒設定的工廠，交貨 <input type="number" id="isDef" min="1" value="${st.defLead}" class="num-in"> 天</label>
          <label class="inline">緩衝 <input type="number" id="isBuf" min="0" value="${st.buffer}" class="num-in"> 天</label>
          <label class="inline">一次補到能賣 <input type="number" id="isCov" min="7" value="${st.cover}" class="num-in"> 天</label></div>
        <p class="hint">交貨天數 = 下單到貨到倉庫大約幾天。緩衝是怕賣得比平常快或工廠延遲多留的天數。</p></div>
      <div class="panel"><div class="panel-head"><h2>每家工廠的交貨天數</h2></div><p class="hint">空著 = 用上面的 ${st.defLead} 天。改完自動存。</p>
        <div class="table-wrap"><table class="dt"><thead><tr><th>廠商</th><th class="n">商品數</th><th class="n">交貨天數</th></tr></thead><tbody>
        ${vends.map((v) => `<tr><td>${esc(I.vendLabel(v))}</td><td class="n">${nf0.format(nItems.get(v) || 0)}</td><td class="n"><input type="number" min="1" class="num-in" data-v="${esc(v)}" value="${st.lead[v] || ''}" placeholder="${st.defLead}"> 天</td></tr>`).join('')}</tbody></table></div></div>`;
    const num = (x, min) => { const v = Math.round(+x); return Number.isFinite(v) && v >= min ? v : null; };
    el.onchange = async (e) => {
      const t = e.target;
      if (t.dataset.v != null) { const lead = { ...st.lead }; const v = num(t.value, 1); if (v) lead[t.dataset.v] = v; else delete lead[t.dataset.v]; await X.saveInv({ lead }); }
      else if (t.id === 'isDef') { const v = num(t.value, 1); if (v) await X.saveInv({ defLead: v }); }
      else if (t.id === 'isBuf') { const v = num(t.value, 0); if (v != null) await X.saveInv({ buffer: v }); }
      else if (t.id === 'isCov') { const v = num(t.value, 7); if (v) await X.saveInv({ cover: v }); }
      else return;
      X.toast('已儲存');
    };
  }

  root.Inv = { build, byStyle, monthly, render, ICON, SEP, parseRoc };
})(window);
