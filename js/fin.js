// 年度三大報表（2026-12-02 使用者要求：銀色金屬光澤的小方塊）
//   資料：S.meta.fin = { v: 1, pl: {年: [{label, sub, v, rate, est}]}, ar: {年: [{title, rep, region, ar, ret, bu, disc, tax, other, paid, adj}]}, exp: {年: [{name, amt}]}, rate: {年: 自己改的成本率}, src }
//   來源：使用者的年報 Excel（「年報表」「應收帳款總表」「費用」三張）；Excel 沒有的年份用網站的收款登記（S.meta.recv）加總。
//   損益表照使用者 Excel 的算法：
//     營業收入 = 應收帳款合計；退貨 = 退貨合計；銷貨折讓 = 折率 + 補價 + 其他（尾數）（2026-12-02 使用者同意尾數併入折讓）
//     營業成本 = 營業收入 × 成本率；退貨成本 = 成本率 × 退貨 × 能再賣的比例（預設 0.8，使用者推估約 8 成能再賣，可改，標紅）
//     營業毛利 = 營業收入 − 退貨 − 營業成本 + 退貨成本 − 銷貨折讓；營業淨利 = 營業毛利 − 營業費用（含自己填的呆帳損失）
//   稅金 = 代收的營業稅，不算損益；調整項 = 收款時間的差額，放應收帳款，不算損益；只有確定收不回來的才自己填「呆帳損失」（2026-12-02 使用者同意）。
(function (root) {
  'use strict';
  const EM = () => root.EngineMeta;
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 2.5h10.5L20 7v14.5H5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M15 2.8V7.4h4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 18.5v-4h2.2v4zm3.9 0V10h2.2v8.5zm3.9 0v-6h2.2v6z"/></svg>';
  const AR_COLS = [['ar', '應收帳款'], ['ret', '退貨金額'], ['bu', '補價金額'], ['disc', '折率金額'], ['tax', '稅金'], ['other', '其他'], ['paid', '實收金額'], ['adj', '調整項']];
  const RESELL = 0.8; // 預設：退貨約 8 成能再賣（使用者推估）；S.meta.fin.resell 可改
  // 費用明細自動分類（名稱裡有這些字 → 年報表的項目）
  const EXP_CAT = [['印刷費用', /印刷/], ['電腦維護', /電腦/], ['汽車保養', /汽車|輪胎|保養/], ['保險費', /保險|產險|壽險/], ['消防費', /消防/], ['會計費', /會計/], ['電梯維護', /電梯/],
    ['運費', /貨運|運費|快遞|物流/], ['進口海運', /海運/], ['廣告費', /廣告/], ['水電費', /水電|電費|水費/], ['租金支出', /租金|房租/], ['交際費', /交際/], ['旅費', /旅費|出差/], ['交通費', /交通|油資|停車/], ['手續費', /手續費/], ['稅捐', /稅/]];
  const catOf = (name) => (EXP_CAT.find(([, re]) => re.test(name)) || ['未分類'])[0];

  const fin = (S) => (S.meta && S.meta.fin) || {};

  // 收款登記（網站自己輸入的）依年 × 業務／地區加總
  function recvBlocks(S, y) {
    const rows = ((S.meta && S.meta.recv && S.meta.recv.rows) || []).filter((r) => Math.floor(r.ym / 100) === y);
    if (!rows.length) return null;
    const m = new Map(), months = new Set();
    for (const r of rows) {
      months.add(r.ym);
      const rep = String(r.rep || '').trim(), region = String(r.region || '').trim() || '未分區';
      const k = rep + '|' + region;
      let b = m.get(k); if (!b) m.set(k, (b = { title: rep ? `${rep} / ${region}` : region, rep, region, ar: 0, ret: 0, bu: 0, disc: 0, tax: 0, other: 0, paid: 0, adj: 0 }));
      ['ar', 'ret', 'bu', 'disc', 'tax', 'other', 'paid'].forEach((f) => { b[f] += +r[f] || 0; });
      b.adj += (r.adj || []).reduce((t, a) => t + (a.s || 1) * (+a.amt || 0), 0);
    }
    return { blocks: [...m.values()], months: months.size };
  }
  // 銷售資料（對照用）：每年的銷貨金額、退貨金額、成本率（1 − 總毛利率）
  // 2026-12-02 使用者決定：年度三大報表一律依「單號月份」（A 欄的帳款月份，和應收帳款總表同一個基準），不跟著「資料與設定」的月份依據。
  //   公司打單日期就是出貨日期，但帳款月份會依收款日往後算（例如中部 20 號結帳，21 號以後的單算下個月；季節性商品先出貨、晚兩個月算帳）。
  function salesByYear(E) {
    if (!E) return {};
    const ds = E.ds, oc = ds.str.ord.codes, yOf = ds.str.ord.dict.map((o) => { const v = parseInt(String(o).slice(0, 3), 10); return Number.isNaN(v) ? 0 : v; });
    const amt = ds.num.amt, prof = ds.num.profit, src = ds.src, m = {};
    for (let i = 0; i < ds.n; i++) {
      const y = yOf[oc[i]]; if (!y) continue;
      const a = m[y] || (m[y] = { sales: 0, returns: 0, profit: 0 });
      if (src[i]) a.returns += amt[i]; else { a.sales += amt[i]; a.profit += prof[i]; }
    }
    Object.values(m).forEach((a) => { a.rate = a.sales ? 1 - a.profit / a.sales : null; });
    return m;
  }
  function years(S) {
    const F = fin(S), ys = new Set([...Object.keys(F.pl || {}), ...Object.keys(F.ar || {}), ...Object.keys(F.exp || {})].map(Number));
    ((S.meta && S.meta.recv && S.meta.recv.rows) || []).forEach((r) => ys.add(Math.floor(r.ym / 100)));
    return [...ys].filter(Boolean).sort((a, b) => a - b);
  }
  function arOf(S, y) {
    const F = fin(S);
    if (F.ar && F.ar[y] && F.ar[y].length) return { blocks: F.ar[y], src: '年報 Excel' };
    const r = recvBlocks(S, y);
    return r ? { blocks: r.blocks, src: `收款登記（${r.months} 個月）`, partial: r.months < 12, months: r.months } : null;
  }
  const sumBlocks = (bl) => { const t = {}; AR_COLS.forEach(([k]) => { t[k] = bl.reduce((s, b) => s + (+b[k] || 0), 0); }); return t; };

  // 某一年的損益表
  function pl(S, y, SY) {
    const F = fin(S), items = (F.pl && F.pl[y]) || null;
    const it = (lbl) => (items || []).find((x) => x.label.replace(/\s/g, '') === lbl);
    const A = arOf(S, y), T = A ? sumBlocks(A.blocks) : null;
    const r = { y, est: {} };
    if (T) { r.rev = T.ar; r.ret = T.ret; r.disc = T.disc + T.bu + T.other; r.src = A.src; r.partial = A.partial; r.months = A.months || 12; r.tax = T.tax; r.other = T.other; r.paid = T.paid; r.adj = T.adj; }
    else if (items) { r.rev = (it('營業收入') || {}).v ?? null; r.ret = (it('退貨') || {}).v ?? null; r.disc = (it('銷貨折讓') || {}).v ?? null; r.src = '年報 Excel（年報表）'; ['rev', 'ret', 'disc'].forEach((k, i) => { const x = it(['營業收入', '退貨', '銷貨折讓'][i]); if (x && x.est) r.est[k] = true; }); }
    if (r.rev == null) return null;
    // 成本率（2026-12-11 使用者要求）：自己設定的 > 銷售資料算的（預設，一直跟著銷售資料，補過的成本也會跟著變）> Excel 營業成本那列右邊的比率（只有銷售資料沒有那一年才用）
    const xc = it('營業成本'), xr = xc && xc.rate != null && xc.rate > 0 && xc.rate < 1.5 ? xc.rate : (xc && xc.v && r.rev ? xc.v / r.rev : null);
    const sr = SY[y] && SY[y].rate;
    const own = F.rate && F.rate[y];
    r.rate = own ?? sr ?? xr ?? null;
    r.rateSrc = own != null ? '自己設定' : sr != null ? '跟著銷售資料' : xr != null ? '年報 Excel（沒有銷售資料）' : '';
    r.rateX = xr; r.rateS = sr;
    r.resell = F.resell != null ? F.resell : RESELL;
    if (r.rate != null) {
      r.cost = r.rev * r.rate; r.retCost = r.rate * (r.ret || 0) * r.resell;
      r.gross = r.rev - (r.ret || 0) - r.cost + r.retCost - (r.disc || 0);
    }
    // 營業費用：年報表「營業費用」和「營業淨利」中間的每一列；沒有的話用費用明細依名稱分類加總
    r.exp = null;
    if (items) {
      const a = items.findIndex((x) => x.label === '營業費用'), b = items.findIndex((x) => x.label.replace(/\s/g, '') === '營業淨利');
      if (a >= 0) {
        const L = items.slice(a + 1, b > a ? b : undefined).filter((x) => x.label !== '營業淨利');
        if (L.some((x) => x.v != null)) { r.exp = L.map((x) => ({ label: x.label, sub: x.sub, v: x.v, est: x.est })); r.expSrc = '年報表'; }
      }
    }
    if (!r.exp && F.exp && F.exp[y] && F.exp[y].length) {
      const m = new Map(); F.exp[y].forEach((e) => { const c = catOf(e.name); m.set(c, (m.get(c) || 0) + e.amt); });
      r.exp = [...m.entries()].map(([label, v]) => ({ label, v })); r.expSrc = '費用明細';
    }
    const bad = F.bad && +F.bad[y]; // 呆帳損失：確定收不回來的，自己填
    if (bad) { r.exp = (r.exp || []).concat([{ label: '呆帳損失', v: bad, own: true }]); if (!r.expSrc) r.expSrc = '自己填'; }
    r.expTotal = r.exp ? r.exp.reduce((t, x) => t + (+x.v || 0), 0) : null;
    if (r.exp && r.exp.some((x) => x.est)) r.est.exp = true;
    r.net = r.gross != null && r.expTotal != null ? r.gross - r.expTotal : null;
    if (SY[y]) { r.sales = SY[y].sales; r.salesRet = SY[y].returns; }
    r.bep = bepOf(r);
    return r;
  }

  // 損益兩平（2026-12-11 使用者要求）：運費、進口海運是「賣越多花越多」的變動成本，從營業毛利再扣掉；其他營業費用當固定費用。
  //   A = 退貨能再賣的比例用目前設定（預設 8 成）；B = 假設退貨只有 2 成能再賣（多扣 成本率 × 退貨 × (設定 − 20%)）。
  //   貢獻毛利率 = (營業毛利 − 運費 − 進口海運) ÷ 營業收入；損益兩平營業收入 = 固定費用 ÷ 貢獻毛利率。
  const RESELL_LOW = 0.2;
  const VAR_RE = [['運費', /運費/], ['進口海運', /海運/]];
  function bepOf(r) {
    if (r.gross == null || !r.rev) return null;
    const v = { 運費: 0, 進口海運: 0 }; let inTotal = 0, found = false;
    if (r.exp) {
      let g = null, parentV = null, subSum = 0;
      const close = () => { if (g) { v[g] += parentV != null ? parentV : subSum; } g = null; parentV = null; subSum = 0; };
      for (const x of r.exp) {
        if (!x.sub || !g) {
          close();
          const m = !x.own && VAR_RE.find(([, re]) => re.test(x.label));
          if (m) { g = m[0]; found = true; parentV = x.v != null ? +x.v : null; inTotal += +x.v || 0; }
          continue;
        }
        subSum += +x.v || 0; inTotal += +x.v || 0;
      }
      close();
    }
    const vc = v.運費 + v.進口海運;
    const fixed = r.expTotal != null ? r.expTotal - inTotal : null;
    const extraLow = Math.max(0, (r.rate || 0) * (r.ret || 0) * (r.resell - RESELL_LOW));
    const gm = r.gross / r.rev, cmA = (r.gross - vc) / r.rev, cmB = (r.gross - extraLow - vc) / r.rev;
    const mo = r.months || 12;
    const be = (cm) => (fixed != null && cm > 0 ? fixed / cm : null);
    const nr = r.rev - (r.ret || 0); // 扣掉退貨的淨額：提醒頁拿淨銷售比，所以用這個當分母
    const cmNetA = nr > 0 ? (r.gross - vc) / nr : null, cmNetB = nr > 0 ? (r.gross - extraLow - vc) / nr : null;
    return { freight: v.運費, ship: v.進口海運, vc, found, fixed, extraLow, gm, cmA, cmB, cmNetA, cmNetB, bepA: be(cmA), bepB: be(cmB), months: mo, resell: r.resell, low: RESELL_LOW };
  }
  // 提醒頁的損益兩平用：最近一個整年、算得出貢獻毛利率的年份
  function latestBep(S) {
    if (!S.E) return null;
    const SY = salesByYear(S.E), P = years(S).map((y) => pl(S, y, SY)).filter((r) => r && r.bep && r.bep.cmNetA > 0);
    const full = P.filter((r) => !r.partial);
    const r = (full.length ? full : P).pop();
    return r ? { y: r.y, partial: !!r.partial, ...r.bep } : null;
  }

  const head = (X, title, sub) => `<div class="view-head plan-head"><span class="plan-ic silver">${ICON}</span><div><h1>${title}</h1><p class="sub">${sub}</p></div></div>`;
  const importBar = (X) => `<div class="panel fin-imp"><div class="toolbar"><label class="btn primary" for="fnFile">匯入年報 Excel</label><input type="file" id="fnFile" accept=".xlsx,.xlsm" hidden>
    <span class="muted">${(fin(X.S).src && fin(X.S).src.name) ? `目前用的是「${X.esc(fin(X.S).src.name)}」（${new Date(fin(X.S).src.at).toLocaleDateString()} 匯入）` : '讀「年報表」「應收帳款總表」「費用」三張工作表；在這台電腦的瀏覽器裡讀，加密保存，不會傳到任何地方。'}</span></div></div>`;
  const bindImport = (X) => { const f = X.$('#fnFile'); if (f) f.onchange = (e) => { const x = e.target.files[0]; e.target.value = ''; if (x) X.importFin(x).catch((er) => X.toast('匯入失敗：' + er.message, 8000)); }; };
  const noData = (X, el, title) => { el.innerHTML = head(X, title, '') + '<div class="panel"><p class="empty">還沒有資料。年報要和銷售資料一起加密保存，請先到「資料與設定」匯入銷售資料（或按「看示範資料」）。</p><p><button class="btn primary" data-go="data">到資料與設定</button></p></div>'; el.onclick = (e) => { if (e.target.closest('[data-go]')) X.go('data'); }; };

  // ===== 損益表 =====
  function renderPL(X) {
    const { S, $, esc, fmt } = X, el = $('#view-fin');
    if (!S.E) return noData(X, el, '損益表');
    const SY = salesByYear(S.E), Y = years(S), P = Y.map((y) => pl(S, y, SY)).filter(Boolean);
    const basis = '依單號月份';
    const money = (v) => (v == null ? '—' : fmt.money(Math.round(v)));
    const cellV = (r, v, est, pctBase = r.rev) => `<td class="n${est ? ' est' : ''}">${money(v)}${v != null && pctBase ? `<small>${fmt.pct(v / pctBase)}</small>` : ''}</td>`;
    const rows = [];
    const line = (label, get, opt = {}) => rows.push(`<tr class="${opt.cls || ''}"><th class="${opt.sub ? 'sub' : ''}">${label}</th>${P.map((r) => { const v = get(r); return v === undefined ? '<td></td>' : cellV(r, v, opt.est && opt.est(r)); }).join('')}</tr>`);
    line('營業收入', (r) => r.rev, { cls: 'b', est: (r) => r.est.rev });
    line('退貨', (r) => r.ret, { sub: 1, est: (r) => r.est.ret });
    line('營業成本', (r) => r.cost ?? null, { est: () => true });
    line('退貨成本', (r) => r.retCost ?? null, { sub: 1, est: () => true });
    line('銷貨折讓（折率＋補價＋尾數）', (r) => r.disc, { est: (r) => r.est.disc });
    line('營業毛利', (r) => r.gross ?? null, { cls: 'b tot' });
    // 費用：各年的項目聯集，照第一次出現的順序
    const labs = []; P.forEach((r) => (r.exp || []).forEach((x) => { if (!labs.some((l) => l.label === x.label)) labs.push({ label: x.label, sub: x.sub }); }));
    rows.push(`<tr class="b"><th>營業費用</th>${P.map((r) => (r.expTotal == null ? '<td class="n muted">費用未記錄</td>' : cellV(r, r.expTotal, r.est.exp))).join('')}</tr>`);
    labs.forEach((l) => rows.push(`<tr class="exp"><th class="sub${l.sub ? '2' : ''}">${esc(l.label)}</th>${P.map((r) => { const x = (r.exp || []).find((e) => e.label === l.label); return x && x.v != null ? cellV(r, x.v, x.est) : '<td></td>'; }).join('')}</tr>`));
    rows.push(`<tr class="b tot"><th>營業淨利</th>${P.map((r) => (r.net == null ? `<td class="n muted">${r.expTotal == null ? '費用未記錄' : '—'}</td>` : `<td class="n ${r.net < 0 ? 'bad' : ''}">${money(r.net)}<small>${fmt.pct(r.net / r.rev)}</small></td>`)).join('')}</tr>`);
    // 對照：銷售資料的數字和應收帳款總表差多少（差超過 1% 標黃）。2026-12-02 使用者要求加退貨
    const vs = (mine, theirs) => P.map((r) => { const a = mine(r), b = theirs(r); if (a == null) return '<td class="n muted">—</td>';
      const d = b ? (a - b) / Math.abs(b) : null; return `<td class="n${d == null || Math.abs(d) > 0.01 ? ' warn' : ''}">${money(a)}<small>${d == null ? '應收帳款沒有' : `差 ${a - b >= 0 ? '+' : ''}${fmt.money(Math.round(a - b))}（${d >= 0 ? '+' : ''}${fmt.pct(d)}）`}</small></td>`; }).join('');
    const cmp = vs((r) => r.sales, (r) => r.rev), cmpRet = vs((r) => r.salesRet, (r) => r.ret);
    el.innerHTML = head(X, '損益表', '每年賺多少：營業收入 − 退貨 − 成本 − 折讓 = 毛利，再減費用 = 營業淨利。<span class="est-key">紅字</span>是推估的數字。') + importBar(X) +
      (P.length ? `<div class="panel"><div class="table-wrap tw-free"><table class="dt fin-t"><thead><tr><th></th>${P.map((r) => `<th class="n">${r.y} 年<small>${esc(r.src)}${r.partial ? '・未滿一年' : ''}</small></th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody>
        <tbody class="ref"><tr><th colspan="${P.length + 1}">對照（不算進上面的損益）</th></tr>
        <tr><th>銷售資料的銷貨金額（${esc(basis)}）<small>和上面的營業收入比</small></th>${cmp}</tr>
        <tr><th>銷售資料的退貨金額（${esc(basis)}）<small>和上面的退貨比</small></th>${cmpRet}</tr>
        <tr><th>稅金（代收的營業稅，之後要繳）</th>${P.map((r) => `<td class="n">${money(r.tax)}</td>`).join('')}</tr>
        <tr><th>調整項（收款時間的差額，算在應收帳款）</th>${P.map((r) => `<td class="n">${money(r.adj)}</td>`).join('')}</tr>
        <tr><th>實收金額</th>${P.map((r) => `<td class="n">${money(r.paid)}</td>`).join('')}</tr></tbody></table></div>
        <p class="hint">營業收入、退貨、銷貨折讓來自應收帳款總表（各業務、各區合計）；尾數併入銷貨折讓。銷售資料的銷貨金額、退貨金額只是對照，和應收帳款差超過 1% 標黃，可能是漏登、重複，或退貨算在不同月份。</p>
        <div class="est-notes"><b class="est-key">紅字是推估，怎麼估的：</b><ul>
          <li>營業成本 = 營業收入 × 成本率（預設跟著銷售資料；每年用哪個寫在下面「營業成本率」）。</li>
          <li>退貨成本 = 成本率 × 退貨 × 能再賣的比例 ${fmt.pct(P[0] ? P[0].resell : RESELL)}（退回的貨大約這麼多能再賣，推估）。</li>
          <li>年報 Excel 裡紅字的數字（例如還沒確定的薪資）照 Excel 標紅。</li></ul></div></div>
      ${bepPanel(X, P)}
      <div class="panel"><div class="panel-head"><h2>營業成本率、退貨、呆帳</h2></div><p class="hint">成本率預設一直跟著銷售資料算（${esc(basis)}，和應收帳款總表同一個基準；每一筆出貨的成本加總 ÷ 銷貨金額，成本是 0 或負數的已經補上），重新匯入資料會自動更新。要用別的數字就在「自己設定」打，清空就回到跟著銷售資料。年報 Excel 的成本率只當對照（那一年沒有銷售資料才用）。呆帳損失只填「確定收不回來」的金額，會放進營業費用。</p>
        <div class="toolbar"><label class="inline">退貨能再賣的比例 <input class="num-in" type="number" min="0" max="100" step="1" id="fnResell" value="${Math.round((P[0] ? P[0].resell : RESELL) * 100)}"> %</label><span class="muted">（推估；退貨成本 = 成本率 × 退貨 × 這個比例）</span></div>
        <div class="table-wrap tw-free"><table class="dt fin-t"><thead><tr><th>年</th><th class="n">年報 Excel（對照）</th><th class="n">銷售資料算的</th><th class="n">現在用</th><th>自己設定成本率（%）</th><th>呆帳損失</th></tr></thead><tbody>
        ${P.map((r) => `<tr><td>${r.y}</td><td class="n">${r.rateX == null ? '—' : fmt.pct(r.rateX)}</td><td class="n">${r.rateS == null ? '—' : fmt.pct(r.rateS)}${r.rateSrc === '自己設定' && r.rateS != null ? ` <button class="btn sm" data-use="${r.y}">改回跟著銷售資料</button>` : ''}</td><td class="n"><b>${r.rate == null ? '—' : fmt.pct(r.rate)}</b><small>${esc(r.rateSrc)}</small></td>
          <td><input class="num-in" type="number" step="0.01" min="0" max="150" data-rate="${r.y}" value="${fin(S).rate && fin(S).rate[r.y] != null ? +(fin(S).rate[r.y] * 100).toFixed(2) : ''}" placeholder="空白＝跟著銷售資料"></td>
          <td><input class="num-in" type="number" step="1" min="0" data-bad="${r.y}" value="${fin(S).bad && fin(S).bad[r.y] ? fin(S).bad[r.y] : ''}" placeholder="沒有"></td></tr>`).join('')}</tbody></table></div></div>`
        : '<div class="panel"><p class="empty">還沒有年報資料。按上面的「匯入年報 Excel」，或在「應收實收帳款」登記收款。</p></div>');
    bindImport(X);
    el.onclick = async (e) => {
      const b = e.target.closest('[data-use]'); if (!b) return;
      const y = +b.dataset.use, r = P.find((x) => x.y === y);
      void r; await saveRate(X, y, null); X.toast(`${y} 年改回跟著銷售資料的成本率`); renderPL(X);
    };
    el.onchange = async (e) => {
      if (e.target.id === 'fnResell') { const v = +e.target.value; if (isFinite(v) && v >= 0 && v <= 100) { await X.saveMetaLight({ fin: { ...fin(S), resell: v / 100 } }); X.toast('已儲存'); renderPL(X); } return; }
      const bd = e.target.closest('[data-bad]');
      if (bd) { const F = fin(S), bad = { ...(F.bad || {}) }, v = Math.round(+bd.value); if (bd.value === '' || !isFinite(v) || v <= 0) delete bad[bd.dataset.bad]; else bad[bd.dataset.bad] = v; await X.saveMetaLight({ fin: { ...F, bad } }); X.toast('已儲存呆帳損失'); renderPL(X); return; }
      const t = e.target.closest('[data-rate]'); if (!t) return;
      const v = t.value === '' ? null : +t.value / 100;
      await saveRate(X, +t.dataset.rate, v != null && isFinite(v) && v >= 0 ? v : null); X.toast('已儲存成本率'); renderPL(X);
    };
    window.__fin = P.map((r) => ({ y: r.y, rev: r.rev, ret: r.ret, salesRet: r.salesRet, gross: r.gross, net: r.net, rate: r.rate, bep: r.bep })); // 測試用
  }
  // 損益兩平表（每年一欄）
  function bepPanel(X, P) {
    const { fmt, esc } = X, L = P.filter((r) => r.bep);
    if (!L.length) return '';
    const money = (v) => (v == null ? '—' : fmt.money(Math.round(v)));
    const pc = (v) => (v == null || !isFinite(v) ? '—' : fmt.pct(v));
    const resA = Math.round(L[0].bep.resell * 100), resB = Math.round(L[0].bep.low * 100);
    const row = (label, f, cls = '', hint = '') => `<tr class="${cls}"><th>${label}${hint ? `<small>${hint}</small>` : ''}</th>${L.map((r) => f(r.bep, r)).join('')}</tr>`;
    const td = (v, c = '') => `<td class="n ${c}">${v}</td>`;
    const safe = (b, r, bep) => { if (bep == null) return td('—'); const s = (r.rev - bep) / r.rev; return td(pc(s), s < 0 ? 'bad' : s < 0.1 ? 'warn' : ''); };
    return `<div class="panel" id="fnBep"><div class="panel-head"><h2>損益兩平（BEP）</h2></div>
      <p class="hint">運費、進口海運是「賣越多花越多」的變動成本，從營業毛利再扣掉，剩下的叫<b>貢獻毛利率</b>；其他營業費用當固定費用。損益兩平 = 固定費用 ÷ 貢獻毛利率（用營業收入算，和上面的營業收入比）。
      A 欄退貨 ${resA}% 能再賣（上面設定的），B 欄假設退貨只有 ${resB}% 能再賣（多扣的退貨成本標紅）。</p>
      <div class="table-wrap tw-free"><table class="dt fin-t bep-t"><thead><tr><th></th>${L.map((r) => `<th class="n">${r.y} 年${r.partial ? '<small>未滿一年</small>' : ''}</th>`).join('')}</tr></thead><tbody>
      ${row('營業毛利率', (b) => td(pc(b.gm)), '', `退貨 ${resA}% 能再賣`)}
      ${row('− 運費', (b, r) => td(b.found ? `${money(b.freight)}<small>${pc(b.freight / r.rev)}</small>` : '<span class="muted">沒有運費資料</span>'), '', '佔營業收入')}
      ${row('− 進口海運', (b, r) => td(`${money(b.ship)}<small>${pc(b.ship / r.rev)}</small>`))}
      ${row(`貢獻毛利率 A（退貨 ${resA}% 能再賣）`, (b) => td(`<b>${pc(b.cmA)}</b>`), 'b')}
      ${row(`− 退貨只剩 ${resB}% 能再賣，多扣的退貨成本`, (b) => td(money(b.extraLow), 'est'))}
      ${row(`貢獻毛利率 B（退貨 ${resB}% 能再賣）`, (b) => td(`<b>${pc(b.cmB)}</b>`, 'est'), 'b')}
      ${row('固定費用（營業費用 − 運費 − 進口海運）', (b) => (b.fixed == null ? td('費用未記錄', 'muted') : td(money(b.fixed))))}
      ${row('損益兩平營業收入 A', (b) => td(b.bepA == null ? '—' : `<b>${money(b.bepA)}</b><small>每月 ${money(b.bepA / b.months)}</small>`), 'b tot')}
      ${row('損益兩平營業收入 B', (b) => td(b.bepB == null ? '—' : `<b>${money(b.bepB)}</b><small>每月 ${money(b.bepB / b.months)}</small>`, 'est'), 'b tot')}
      ${row('實際營業收入', (b, r) => td(`${money(r.rev)}<small>每月 ${money(r.rev / b.months)}</small>`))}
      ${row('安全邊際 A', (b, r) => safe(b, r, b.bepA), '', '（營業收入 − 損益兩平）÷ 營業收入')}
      ${row('安全邊際 B', (b, r) => safe(b, r, b.bepB))}
      </tbody></table></div>
      <p class="hint">運費依年報表「運費」那一列（沒有金額就把下面各家貨運加起來）；進口海運依「進口海運」那一列；年報表沒有的年份用費用明細依名稱分類。貢獻毛利率 B 是推估（紅字）。</p></div>`;
  }
  async function saveRate(X, y, v) { const F = fin(X.S), rate = { ...(F.rate || {}) }; if (v == null) delete rate[y]; else rate[y] = v; await X.saveMetaLight({ fin: { ...F, rate } }); }

  // ===== 應收帳款總表 =====
  function renderAR(X) {
    const { S, $, esc, fmt, nf0, Charts } = X, el = $('#view-finAR');
    if (!S.E) return noData(X, el, '應收帳款總表');
    const Y = years(S).filter((y) => arOf(S, y));
    const F = (S.finF = S.finF || {}); if (!Y.includes(F.y)) F.y = Y[Y.length - 1];
    const A = F.y ? arOf(S, F.y) : null;
    el.innerHTML = head(X, '應收帳款總表', '各業務、各區的應收、退貨、補價、折率、稅金、其他、實收、調整項，每年合計。') + importBar(X) +
      (A ? `<div class="toolbar"><label class="inline">年 <select id="faY">${Y.map((y) => `<option value="${y}" ${y === F.y ? 'selected' : ''}>${y} 年</option>`).join('')}</select></label><span class="muted">來源：${esc(A.src)}</span></div>
      <div class="panel"><div class="panel-head"><h2>各業務、各區的應收帳款</h2></div><div id="faChart"></div></div>
      <div class="panel"><div class="table-wrap tw-free" id="faT"></div></div>` : '<div class="panel"><p class="empty">還沒有應收帳款總表的資料。</p></div>');
    bindImport(X);
    if (!A) return;
    $('#faY').onchange = (e) => { F.y = +e.target.value; renderAR(X); };
    const bl = A.blocks.slice().sort((a, b) => b.ar - a.ar), T = sumBlocks(bl);
    Charts.hbars($('#faChart'), { rows: bl.map((b) => ({ label: b.title, value: b.ar, cls: b.rep ? X.colorOf('rep', b.rep) : 'c16', note: fmt.pct(T.ar ? b.ar / T.ar : 0) })), fmt: fmt.big, limit: 30 });
    const tr = (b, cls = '') => `<tr class="${cls}"><td>${esc(b.title)}</td>${AR_COLS.map(([k]) => `<td class="n">${fmt.money(Math.round(b[k] || 0))}</td>`).join('')}</tr>`;
    $('#faT').innerHTML = `<table class="dt fin-t"><thead><tr><th>業務／地區</th>${AR_COLS.map(([, l]) => `<th class="n">${l}</th>`).join('')}</tr></thead><tbody>${bl.map((b) => tr(b)).join('')}
      ${tr({ title: 'TOTAL', ...T }, 'b tot')}<tr class="muted"><td>佔應收帳款</td>${AR_COLS.map(([k]) => `<td class="n">${T.ar ? fmt.pct(T[k] / T.ar) : '—'}</td>`).join('')}</tr></tbody></table>`;
    window.__finAR = { y: F.y, n: bl.length, ar: T.ar };
  }

  // ===== 費用明細 =====
  function renderExp(X) {
    const { S, $, esc, fmt } = X, el = $('#view-finExp');
    if (!S.E) return noData(X, el, '費用明細');
    const FX = fin(S), Y = Object.keys(FX.exp || {}).map(Number).sort((a, b) => a - b);
    const F = (S.finE = S.finE || {}); if (!Y.includes(F.y)) F.y = Y[Y.length - 1];
    const L = F.y ? FX.exp[F.y] : null;
    el.innerHTML = head(X, '費用明細', '一筆一筆的費用，依名稱自動分到年報表的項目，和年報表的數字對照。') + importBar(X) +
      (L ? `<div class="toolbar"><label class="inline">年 <select id="feY">${Y.map((y) => `<option value="${y}" ${y === F.y ? 'selected' : ''}>${y} 年</option>`).join('')}</select></label></div>
      <div class="grid2"><div class="panel"><div class="panel-head"><h2>依項目合計</h2></div><p class="hint">名稱裡有「印刷」「汽車」「電梯」這些字就自動分類；和年報表差很多的標黃。</p><div class="table-wrap" id="feSum"></div></div>
      <div class="panel"><div class="panel-head"><h2>每一筆（${L.length} 筆）</h2></div><div class="table-wrap" id="feList"></div></div></div>` : '<div class="panel"><p class="empty">年報 Excel 裡還沒有「費用」的資料。</p></div>');
    bindImport(X);
    if (!L) return;
    $('#feY').onchange = (e) => { F.y = +e.target.value; renderExp(X); };
    const m = new Map(); L.forEach((e) => { const c = catOf(e.name); m.set(c, (m.get(c) || 0) + e.amt); });
    const items = (FX.pl && FX.pl[F.y]) || [];
    const plV = (c) => { const x = items.find((i) => i.label === c); return x ? x.v : null; };
    $('#feSum').innerHTML = `<table class="dt"><thead><tr><th>項目</th><th class="n">明細合計</th><th class="n">年報表</th><th class="n">差</th></tr></thead><tbody>${[...m.entries()].sort((a, b) => b[1] - a[1]).map(([c, v]) => {
      const p = plV(c), d = p == null ? null : v - p;
      return `<tr><td>${esc(c)}</td><td class="n">${fmt.money(Math.round(v))}</td><td class="n">${p == null ? '—' : fmt.money(Math.round(p))}</td><td class="n${d && Math.abs(d) > Math.max(1, Math.abs(p) * 0.01) ? ' warn' : ''}">${d == null ? '' : fmt.money(Math.round(d))}</td></tr>`; }).join('')}</tbody></table>`;
    $('#feList').innerHTML = `<table class="dt"><thead><tr><th>名稱</th><th>分到</th><th class="n">金額</th></tr></thead><tbody>${L.map((e) => `<tr><td>${esc(e.name)}</td><td>${esc(catOf(e.name))}</td><td class="n">${fmt.money(e.amt)}</td></tr>`).join('')}</tbody></table>`;
  }

  // ===== 資產負債表、現金流量表：還需要的資料 =====
  const NEED = {
    finBS: ['資產負債表', '某一天（通常是年底）公司有什麼（資產）、欠什麼（負債）、老闆的錢（權益）。', [
      ['現金、銀行存款', '年底各銀行帳戶餘額', '還沒有'], ['應收帳款', '收款登記可以算還沒收的錢；年底的實際餘額更準', '部分有（收款登記）'], ['應收票據', '收到還沒到期的支票（收款登記的支票明細）', '部分有'],
      ['存貨', '年底盤點的金額；庫存系統的帳上金額可以參考，但目前不準', '參考（庫存系統）'], ['車子、房子、設備', '買進價格、年份，每年折舊', '還沒有'],
      ['應付帳款', '欠工廠的貨款（進貨表的 PAY 欄可能是付款紀錄，待確認）', '還沒有'], ['應付營業稅', '銷項稅額 − 進項稅額（401 報表）', '還沒有'], ['借款', '銀行借款餘額', '還沒有'], ['股本、保留盈餘', '公司登記資本額、歷年累積的盈餘', '還沒有']]],
    finCF: ['現金流量表', '一年裡現金從哪裡來、花到哪裡去：營業、投資（買設備）、籌資（借款、分紅）三塊。', [
      ['營業收到的現金', '實收金額（應收帳款總表已有）', '有'], ['付給工廠的現金', '進貨付款紀錄（PAY 欄待確認）', '還沒有'], ['付的費用、薪資', '費用明細（已有，113 年起）', '部分有'],
      ['買賣設備、車子', '固定資產清單', '還沒有'], ['借款、還款、股東往來、分紅', '銀行對帳單、股東往來', '還沒有'], ['年初、年底現金', '銀行帳戶餘額', '還沒有']]],
  };
  function renderNeed(X, view) {
    const [title, sub, L] = NEED[view], el = X.$('#view-' + view);
    el.innerHTML = head(X, title, sub) + `<div class="panel"><div class="panel-head"><h2>需要的資料</h2></div><div class="table-wrap"><table class="dt"><thead><tr><th>項目</th><th>從哪裡來</th><th>目前</th></tr></thead><tbody>
      ${L.map(([a, b, c]) => `<tr><td><b>${X.esc(a)}</b></td><td>${X.esc(b)}</td><td class="${c === '有' ? 'ok' : c === '還沒有' ? 'muted' : 'soon'}">${X.esc(c)}</td></tr>`).join('')}</tbody></table></div>
      <p class="hint">這些資料齊了就能做出來。可以先從會計師每年做的帳拿年底數字。</p></div>`;
  }

  function render(X, view) {
    if (view === 'finAR') return renderAR(X);
    if (view === 'finExp') return renderExp(X);
    if (NEED[view]) return renderNeed(X, view);
    return renderPL(X);
  }
  // 匯入時把 Excel 讀到的合進 S.meta.fin：檔案裡有的年份整年取代（每一張表分開算）
  function merge(F0, got, name) {
    const F = { ...(F0 || {}), v: 1 };
    ['pl', 'ar', 'exp'].forEach((k) => { F[k] = { ...(F[k] || {}) }; Object.entries(got[k] || {}).forEach(([y, v]) => { F[k][y] = v; }); });
    F.src = { name, at: Date.now() };
    return F;
  }
  root.Fin = { render, merge, pl, bepOf, latestBep, salesByYear, years, recvBlocks, catOf, ICON };
})(window);
