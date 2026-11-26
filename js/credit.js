// 信用額度（2026-11-26，使用者決定）：額度 = 近 12 個月平均每月淨銷售 × 2，可以手動改（S.meta.credit = { 客戶代號: 金額 }）。
//   平均：近 12 個月（到銷售資料最新月份）的淨銷售（出貨 − 退貨）÷ 月數；客戶第一次買不到 12 個月、或資料不到 12 個月時，用實際的月數。
//   目前欠款：有收款登記的客戶 = 最近一次登記那個月還沒收的（應收淨額 − 實收），加上之後月份的淨銷售；
//             沒有收款登記的客戶 = 估最近 2 個月的淨銷售（月結）。銷售金額不含稅。
(function (root) {
  'use strict';
  const EM = () => root.EngineMeta;
  const addM = (ym, k) => { let y = Math.floor(ym / 100), m = ym % 100 + k; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return y * 100 + m; };

  function compute(E, meta) {
    const ds = E.ds, ref = E.maxYm, from = addM(ref, -11);
    const cust = ds.str.cust, cn = ds.str.cname, rep = ds.str.rep, ym = ds.num.ym, amt = ds.num.amt, src = ds.src;
    const C = new Map();
    for (let i = 0; i < ds.n; i++) {
      const code = String(cust.dict[cust.codes[i]] || '').trim(); if (!code) continue;
      let c = C.get(code);
      if (!c) C.set(code, (c = { code, name: '', rep: '', region: root.Dataset.regionOf(code), first: 999999, last: 0, byM: new Map() }));
      const y = ym[i], v = src[i] ? -amt[i] : amt[i];
      c.byM.set(y, (c.byM.get(y) || 0) + v);
      if (!src[i]) { if (y < c.first) c.first = y; if (y >= c.last) { c.last = y; c.name = cn.dict[cn.codes[i]] || c.name; c.rep = rep.dict[rep.codes[i]] || c.rep; } }
    }
    const manual = (meta && meta.credit) || {};
    const recv = ((meta && meta.recv && meta.recv.rows) || []);
    const lastReg = new Map(); recv.forEach((r) => { if (!lastReg.has(r.code) || r.ym > lastReg.get(r.code)) lastReg.set(r.code, r.ym); });
    const months = (a, b) => (Math.floor(b / 100) - Math.floor(a / 100)) * 12 + (b % 100) - (a % 100) + 1;
    const list = [];
    for (const c of C.values()) {
      if (c.first === 999999) continue; // 只有退貨
      let sum = 0; for (const [y, v] of c.byM) if (y >= from && y <= ref) sum += v;
      const n = Math.max(1, Math.min(12, months(Math.max(from, c.first, E.minYm), ref)));
      const avg = sum / n;
      const auto = Math.max(0, Math.round((avg * 2) / 1000) * 1000);
      const man = manual[c.code];
      const limit = man != null && man !== '' ? +man : auto;
      // 目前欠款
      let owe = 0, basis;
      const L = lastReg.get(c.code);
      if (L) {
        recv.filter((r) => r.code === c.code && r.ym === L).forEach((r) => { owe += root.Recv.calc(r).due - (+r.paid || 0); });
        for (const [y, v] of c.byM) if (y > L && y <= ref) owe += v;
        basis = `收款登記到 ${EM().ymLabel(L)}`;
      } else {
        owe = (c.byM.get(ref) || 0) + (c.byM.get(addM(ref, -1)) || 0);
        basis = '估：近 2 個月出貨';
      }
      owe = Math.round(owe);
      const active = c.last >= from;
      list.push({ ...c, byM: undefined, sum, n, avg, auto, manual: man != null && man !== '' ? +man : null, limit, owe, basis, est: !L, left: limit - owe, use: limit > 0 ? owe / limit : (owe > 0 ? Infinity : 0), over: !!L && owe > limit && owe > 0, estOver: !L && owe > limit && owe > 0, active });
    }
    return { list, ref, from };
  }

  function render(X) {
    const { S, $, esc, fmt, nf0, Charts } = X;
    const el = $('#creditBody');
    const R = compute(S.E, S.meta);
    const F = (S.credit = S.credit || { q: '', over: false, all: false, sort: { key: 'use', dir: -1 } });
    const act = R.list.filter((c) => c.active);
    const over = act.filter((c) => c.over);
    el.innerHTML = X.kpiHtml([
      { k: '超過額度', v: over.length ? `<span class="bad">${nf0.format(over.length)} 位</span>` : '<span class="ok">0 位</span>', d: `有收款登記的客戶；超過合計 ${fmt.money(over.reduce((t, c) => t + c.owe - c.limit, 0))}` + (act.some((c) => c.estOver) ? `。另有 ${nf0.format(act.filter((c) => c.estOver).length)} 位沒有登記、用估的可能超過` : '') },
      { k: '欠款合計', v: fmt.big(act.reduce((t, c) => t + Math.max(0, c.owe), 0)), d: `${nf0.format(act.length)} 位近 12 個月有買的客戶` },
      { k: '額度合計', v: fmt.big(act.reduce((t, c) => t + c.limit, 0)), d: `${nf0.format(act.filter((c) => c.manual != null).length)} 位手動改過` },
      { k: '計算期間', v: `${EM().ymLabel(R.from)}～${EM().ymLabel(R.ref)}`, d: '近 12 個月平均 × 2' },
    ]) + `<div class="panel"><div class="panel-head"><h2>使用最多額度的客戶</h2></div><p class="hint">欠款 ÷ 額度。有收款登記、超過 100% 的是深紅；沒有登記、用估的是另一個顏色。</p><div id="crTop"></div></div>
      <div class="panel"><div class="panel-head"><h2>客戶信用額度</h2><button class="btn" id="crCsv">匯出 CSV</button></div>
      <p class="hint">額度 = 近 12 個月平均每月淨銷售（出貨 − 退貨，不含稅）× 2，取到千位；客戶買不到 12 個月就用實際的月數平均。要給不一樣的額度，直接在「額度」欄打數字；清空 = 回到自動算。
      目前欠款：有收款登記的客戶 = 最近一次登記還沒收的 ＋ 之後月份的出貨；沒有登記的先估近 2 個月的出貨。</p>
      <div class="toolbar"><input type="search" id="crQ" placeholder="搜尋代號、客戶" value="${esc(F.q)}"><label class="inline"><input type="checkbox" id="crOver" ${F.over ? 'checked' : ''}> 只看超過額度的（含估的）</label>
        <label class="inline"><input type="checkbox" id="crAll" ${F.all ? 'checked' : ''}> 也列出近 12 個月沒買的</label></div><div class="table-wrap" id="crTable"></div></div>`;
    const top = act.filter((c) => c.owe > 0 && c.limit > 0).sort((a, b) => b.use - a.use).slice(0, 15);
    Charts.hbars($('#crTop'), { rows: top.map((c) => ({ label: `${c.code} ${c.name}`, value: c.use, cls: c.over ? 'total-red' : c.estOver ? 'c3' : 'c1', note: fmt.big(c.owe) })), fmt: fmt.pct, limit: 15 });
    const s = F.q.toLowerCase();
    let rows = (F.all ? R.list : act).filter((c) => (!F.over || c.over || c.estOver) && (!s || (c.code + ' ' + c.name).toLowerCase().includes(s)));
    rows = X.sortRows(rows, F.sort, (c) => (F.sort.key === 'use' && !Number.isFinite(c.use) ? 1e9 : c[F.sort.key]));
    const cols = [{ key: 'code', label: '代號' }, { key: 'name', label: '客戶', cls: 'lbl' }, { key: 'region', label: '地區' }, { key: 'rep', label: '業務' },
      { key: 'avg', label: '近12月平均每月', n: 1, fmt: 'money' },
      { key: 'limit', label: '額度', n: 1, render: (c) => `<input class="num-in cr-in${c.manual != null ? ' man' : ''}" type="number" step="1000" min="0" data-c="${esc(c.code)}" value="${c.manual != null ? c.manual : ''}" placeholder="${nf0.format(c.auto)}">${c.manual != null ? `<small class="muted">自動 ${nf0.format(c.auto)}</small>` : ''}` },
      { key: 'owe', label: '目前欠款', n: 1, render: (c) => `${fmt.money(c.owe)}<small class="muted">${esc(c.basis)}</small>` },
      { key: 'left', label: '還可以用', n: 1, render: (c) => `<span class="${c.left < 0 ? 'bad' : ''}">${fmt.money(c.left)}</span>` },
      { key: 'use', label: '使用', n: 1, render: (c) => (c.limit > 0 ? `<span class="${c.over ? 'bad' : c.use >= 0.8 ? 'soon' : ''}">${fmt.pct(c.use)}</span>${c.estOver ? '<small class="muted">估的</small>' : ''}` : (c.owe > 0 ? '<span class="bad">沒有額度</span>' : '—')) }];
    X.table($('#crTable'), cols, rows, { sort: F.sort, onSort: (k) => { if (k === 'limit') return; F.sort = X.toggleSort(F.sort, k); render(X); }, empty: '沒有符合的客戶' });
    $('#crQ').oninput = (e) => { clearTimeout(render.t); render.t = setTimeout(() => { F.q = e.target.value.trim(); render(X); const q = $('#crQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
    $('#crOver').onchange = (e) => { F.over = e.target.checked; render(X); };
    $('#crAll').onchange = (e) => { F.all = e.target.checked; render(X); };
    $('#crTable').onchange = async (e) => {
      const t = e.target.closest('.cr-in'); if (!t) return;
      const credit = { ...((S.meta && S.meta.credit) || {}) };
      const v = Math.round(+t.value);
      if (t.value === '' || !Number.isFinite(v) || v < 0) delete credit[t.dataset.c]; else credit[t.dataset.c] = v;
      await X.saveMetaLight({ credit }); X.toast(t.value === '' ? '已回到自動算的額度' : '已儲存額度'); render(X);
    };
    X.$('#crCsv').onclick = () => X.downloadCsv('信用額度.csv', ['代號', '客戶', '地區', '業務', '近12月平均每月淨銷售', '自動額度', '手動額度', '額度', '目前欠款', '欠款依據', '還可以用'],
      rows.map((c) => [c.code, c.name, c.region, c.rep, Math.round(c.avg), c.auto, c.manual == null ? '' : c.manual, c.limit, c.owe, c.basis, c.left]));
    window.__credit = { n: act.length, over: over.length, first: rows[0] && { code: rows[0].code, auto: rows[0].auto, limit: rows[0].limit, owe: rows[0].owe } }; // 測試用
  }

  root.Credit = { compute, render };
})(window);
