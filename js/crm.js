// 客戶管理（2026-11-27 使用者要求：淺紫色、主選單右邊的小方塊；左邊欄位 = 客戶基本資料、信用額度、建議）
//   客戶基本資料：從銷售資料算出來的（地區、業務、第一次／最近一次買、購買頻率、近 12 個月淨銷售、信用額度、折率）
//   ＋自己填的資料卡（聯絡人、電話、LINE、地址、統一編號、付款條件、備註、拜訪紀錄），存在 S.meta.crm.cards[客戶代號]，跟資料一起加密。
(function (root) {
  'use strict';
  const EM = () => root.EngineMeta;
  const FIELDS = [['full', '客戶全名'], ['owner', '負責人'], ['contact', '其他聯絡人'], ['phone', '電話'], ['mobile', '手機／LINE'], ['addr', '地址'], ['repCode', '負責業務（客戶資料表）'], ['taxId', '統一編號'], ['terms', '付款條件'], ['kind', '類型（門市、批發…）'], ['note', '備註']];
  // 客戶資料表 E 欄「地址和電話」拆成地址、電話（2026-12-02）：抓出像電話的號碼（0 開頭、可以有 TEL／電話／傳真、分機），剩下的當地址
  const TEL = /(?:(?:TEL|Tel|tel|FAX|Fax|fax|電話|手機|行動|傳真)\s*[:：.]?\s*)?(?:\(0\d{1,3}\)|（0\d{1,3}）|0\d{1,3})[\s\-－‐]?\d{3,4}[\s\-－‐]?\d{3,4}(?:\s*(?:#|＃|轉|ext\.?)\s*\d{1,5})?/g;
  function splitAddrTel(s) {
    s = String(s || '').trim();
    const tel = (s.match(TEL) || []).map((x) => x.trim());
    let addr = s.replace(TEL, ' ').replace(/(?:TEL|電話|傳真|FAX)\s*[:：]?\s*$/i, '').replace(/[\s,，、;；/／|]+/g, (m) => (/[,，、;；/／|]/.test(m) ? ' ' : ' ')).trim();
    addr = addr.replace(/^[\s,，、;；/／|]+|[\s,，、;；/／|:：]+$/g, '');
    return { addr, phone: tel.join('、') };
  }
  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7.5" r="3.6"/><path d="M2.4 20.2c0-3.9 3-6.6 6.6-6.6s6.6 2.7 6.6 6.6z"/><path d="M16.2 4.6a3.3 3.3 0 0 1 0 6.3M18.4 13.9c2 .9 3.3 3 3.3 5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const cards = (S) => ((S.meta && S.meta.crm && S.meta.crm.cards) || {});

  function list(X) {
    const { S } = X;
    const cs = S.E.customers({}, 0).list;
    const cr = new Map(root.Credit.compute(S.E, S.meta).list.map((c) => [c.code, c]));
    const C = cards(S);
    // 客戶資料表裡有、但還沒有交易紀錄的客戶也列出來
    const have = new Set(cs.map((c) => String(c.code || '').trim()));
    Object.keys(C).forEach((k) => { if (!have.has(k) && C[k].name) cs.push({ code: k, name: C[k].name, region: root.Dataset.regionOf(k), rep: C[k].repCode || '', first: null, last: null, lastDate: 0, freq: null, noSales: true }); });
    return cs.map((c) => {
      const k = String(c.code || '').trim(), x = cr.get(k), card = C[k] || {};
      return { ...c, code: k, net12: x ? x.sum : 0, limit: x ? x.limit : null, owe: x ? x.owe : null, over: x && (x.over || x.estOver), card,
        contact: card.owner || card.contact || '', phone: card.phone || card.mobile || '', visits: (card.visits || []).length, filled: FIELDS.some(([f]) => card[f]) };
    });
  }

  function render(X) {
    const { S, $, esc, fmt, nf0 } = X;
    const el = $('#view-crm');
    const head = `<div class="view-head plan-head"><span class="plan-ic">${ICON}</span><div><h1>客戶基本資料</h1><p class="sub">買賣紀錄從銷售資料自動算；聯絡人、電話、地址、付款條件等自己填，跟資料一起加密存在這台裝置（也會跟著資料包到手機）。</p></div></div>`;
    if (!S.E) { el.innerHTML = head + '<div class="panel"><p class="empty">還沒有資料。到「資料與設定」匯入銷售資料（或按「看示範資料」）。</p><p><button class="btn primary" data-go="data">到資料與設定</button></p></div>'; el.onclick = (e) => { if (e.target.closest('[data-go]')) X.go('data'); }; return; }
    const F = (S.crmF = S.crmF || { q: '', act: true, sort: { key: 'net12', dir: -1 } });
    const all = list(X);
    const ref = S.E.maxYm;
    const from = (() => { let y = Math.floor(ref / 100), m = ref % 100 - 11; if (m < 1) { m += 12; y--; } return y * 100 + m; })();
    const act = all.filter((c) => c.last >= from);
    el.innerHTML = head + X.kpiHtml([
      { k: '近 12 個月有買', v: nf0.format(act.length) + ' 位', d: `全部 ${nf0.format(all.length)} 位` },
      { k: '資料卡填了', v: nf0.format(all.filter((c) => c.filled).length) + ' 位', d: '點一位客戶填' },
      { k: '超過信用額度', v: nf0.format(act.filter((c) => c.over).length) + ' 位', d: '含沒有收款登記、用估的' },
      { k: '這個月新客戶', v: nf0.format(all.filter((c) => c.first === ref).length) + ' 位', d: EM().ymLabel(ref) + ' 第一次買' },
    ]) + `<div class="panel"><div class="panel-head"><h2>客戶列表</h2><span><label class="btn primary" for="cmFile">匯入客戶資料 Excel</label><input type="file" id="cmFile" accept=".xlsx,.xlsm,.xls" hidden> <button class="btn" id="cmCsv">匯出 CSV</button></span></div>
      <p class="hint">客戶資料表 Excel：最後一個工作表「ALL」，A 業務代碼、B 客戶代碼、C 客戶名、D 客戶全名、E 地址和電話、F 負責人、G 其他聯絡人。在這台電腦的瀏覽器裡讀，不會傳到任何地方；Excel 有的欄位會更新，你在網站自己填的（付款條件、備註、拜訪紀錄等）不會動。</p>
      <div class="toolbar"><input type="search" id="cmQ" placeholder="搜尋代號、客戶、聯絡人、電話" value="${esc(F.q)}"><label class="inline"><input type="checkbox" id="cmAct" ${F.act ? 'checked' : ''}> 只看近 12 個月有買的</label></div>
      <p class="hint">點一列打開客戶資料卡。</p><div class="table-wrap" id="cmTable"></div></div>`;
    const s = F.q.toLowerCase();
    const rows = X.sortRows((F.act ? act : all).filter((c) => !s || [c.code, c.name, c.contact, c.phone, c.card.addr, c.card.full, c.card.contact].join(' ').toLowerCase().includes(s)), F.sort, (c) => { const v = c[F.sort.key]; return v == null ? -1 : v; });
    const cols = [{ key: 'code', label: '代號' }, { key: 'name', label: '客戶', cls: 'lbl' }, { key: 'region', label: '地區' }, { key: 'rep', label: '業務' },
      { key: 'contact', label: '負責人', render: (c) => esc(c.contact) || '<span class="muted">—</span>' }, { key: 'phone', label: '電話', render: (c) => esc(c.phone) || '<span class="muted">—</span>' },
      { key: 'first', label: '第一次買', render: (c) => (c.first ? EM().ymLabel(c.first) : '<span class="muted">沒有交易</span>') }, { key: 'lastDate', label: '最近一次', render: (c) => (c.lastDate ? EM().dayLabel(c.lastDate) : c.last ? EM().ymLabel(c.last) : '—') },
      { key: 'freq', label: '多久買一次', n: 1, render: (c) => (c.freq ? nf0.format(Math.round(c.freq)) + ' 天' : '—') },
      { key: 'net12', label: '近 12 個月淨銷售', n: 1, fmt: 'money' },
      { key: 'limit', label: '信用額度', n: 1, render: (c) => (c.limit == null ? '—' : `<span class="${c.over ? 'bad' : ''}">${fmt.money(c.limit)}</span>`) }];
    X.table($('#cmTable'), cols, rows, { limit: 200, sort: F.sort, onSort: (k) => { F.sort = X.toggleSort(F.sort, k); render(X); }, onRow: (c) => openCard(X, c), empty: '沒有符合的客戶' });
    $('#cmQ').oninput = (e) => { clearTimeout(render.t); render.t = setTimeout(() => { F.q = e.target.value.trim(); render(X); const q = $('#cmQ'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 250); };
    $('#cmAct').onchange = (e) => { F.act = e.target.checked; render(X); };
    $('#cmFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) X.importCust(f).catch((er) => X.toast('匯入失敗：' + er.message, 8000)); };
    $('#cmCsv').onclick = () => X.downloadCsv('客戶基本資料.csv', ['代號', '客戶', '地區', '業務', ...FIELDS.map((f) => f[1]), '第一次買', '最近一次', '近12個月淨銷售', '信用額度'],
      rows.map((c) => [c.code, c.name, c.region, c.rep, ...FIELDS.map(([f]) => c.card[f] || ''), EM().ymLabel(c.first), c.lastDate ? EM().dayLabel(c.lastDate) : EM().ymLabel(c.last), Math.round(c.net12), c.limit ?? '']));
    el.onclick = null;
    window.__crm = { n: all.length, act: act.length }; // 測試用
  }

  async function saveCard(X, code, patch) {
    const crm = { ...((X.S.meta && X.S.meta.crm) || {}) };
    const all = { ...(crm.cards || {}) };
    const c = { ...(all[code] || {}), ...patch };
    Object.keys(c).forEach((k) => { if (c[k] === '' || (Array.isArray(c[k]) && !c[k].length)) delete c[k]; });
    if (Object.keys(c).length) all[code] = c; else delete all[code];
    await X.saveMetaLight({ crm: { ...crm, cards: all } });
  }

  function openCard(X, c) {
    const { S, esc, fmt, nf0 } = X;
    const card = cards(S)[c.code] || {};
    const rate = S.meta && S.meta.recvRates && S.meta.recvRates[c.code];
    const cr = X.creditOf(c.code);
    const visits = (card.visits || []).slice().sort((a, b) => b.d - a.d);
    const today = (() => { const n = new Date(); return (n.getFullYear() - 1911) * 10000 + (n.getMonth() + 1) * 100 + n.getDate(); })();
    X.openDrawer(`${c.code} ${c.name}`, `${c.region}・業務 ${c.rep || '—'}`, X.kpiHtml([
      { k: '近 12 個月淨銷售', v: fmt.big(c.net12 || 0) }, { k: '多久買一次', v: c.freq ? Math.round(c.freq) + ' 天' : '—', d: c.first ? `第一次 ${EM().ymLabel(c.first)}` : '還沒有交易紀錄' },
      { k: '信用額度', v: cr ? fmt.big(cr.limit) : '—', d: cr ? `目前欠 ${fmt.money(cr.owe)}${cr.est ? '（估）' : ''}` : '' }, { k: '折率', v: rate ? esc(rate) + '%' : '—', d: '收款登記帶入的' }]) +
      `<h3>資料卡</h3><form class="crm-card" id="cmCard">${FIELDS.map(([f, l]) => `<label><span>${l}</span>${f === 'note' || f === 'addr' ? `<textarea name="${f}" rows="2">${esc(card[f] || '')}</textarea>` : `<input name="${f}" value="${esc(card[f] || '')}"${f === 'phone' || f === 'mobile' ? ' inputmode="tel"' : ''}>`}</label>`).join('')}</form>
      ${card.addrTel ? `<p class="hint">客戶資料表原本的「地址和電話」：${esc(card.addrTel)}（地址、電話是自動拆的，拆錯可以直接改上面的格子）</p>` : ''}
      <p class="muted" id="cmSaved">改完離開格子就會存。</p>
      <h3>拜訪與聯絡紀錄（${nf0.format(visits.length)} 筆）</h3>
      <form class="crm-visit" id="cmVisit"><input name="d" value="${EM().dayLabel(today)}" size="10" aria-label="日期"><input name="t" placeholder="聊了什麼、客人反應" aria-label="內容"><input name="next" placeholder="下次（例如 115/12/10）" size="12" aria-label="下次"><button class="btn primary">記下來</button></form>
      <div class="table-wrap"><table class="dt" id="cmVis"><thead><tr><th>日期</th><th>內容</th><th>下次</th><th></th></tr></thead><tbody>${visits.map((v) => `<tr><td>${EM().dayLabel(v.d)}</td><td>${esc(v.t)}</td><td>${v.next ? EM().dayLabel(v.next) : ''}</td><td><button class="btn sm" data-del="${esc(v.id)}">刪除</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">還沒有紀錄。</td></tr>'}</tbody></table></div>`);
    const box = document.querySelector('#drawerContent');
    box.querySelector('#cmCard').addEventListener('change', async (e) => {
      const t = e.target; if (!t.name) return;
      await saveCard(X, c.code, { [t.name]: t.value.trim() });
      box.querySelector('#cmSaved').textContent = '已儲存'; X.rerender();
    });
    box.querySelector('#cmVisit').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target, d = root.Inv.parseRoc(f.d.value), nx = f.next.value.trim() ? root.Inv.parseRoc(f.next.value) : 0;
      if (!d) { X.toast('日期請寫成 115/11/27'); return; }
      if (!f.t.value.trim()) { X.toast('寫一下聊了什麼'); return; }
      const v = { id: Date.now().toString(36), d, t: f.t.value.trim(), ...(nx ? { next: nx } : {}) };
      await saveCard(X, c.code, { visits: (card.visits || []).concat(v) });
      X.toast('已記下來'); X.rerender(); openCard(X, { ...c });
    });
    box.querySelector('#cmVis').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-del]'); if (!b) return;
      await saveCard(X, c.code, { visits: (card.visits || []).filter((v) => v.id !== b.dataset.del) });
      X.toast('已刪除'); X.rerender(); openCard(X, { ...c });
    });
  }

  // 把客戶資料表讀到的列合進資料卡：Excel 有值的欄位用 Excel 的，其他（自己填的）不動
  function mergeBook(cardsIn, rows) {
    const out = { ...cardsIn }; let upd = 0, add = 0;
    for (const r of rows) {
      const k = String(r.code).trim(), old = out[k] || {}, { addr, phone } = splitAddrTel(r.addrTel);
      const nw = { ...old };
      const put = (f, v) => { if (v) nw[f] = v; };
      put('name', r.name); put('full', r.full); put('addr', addr); put('phone', phone); put('owner', r.owner); put('contact', r.other); put('repCode', r.rep);
      if (r.addrTel) nw.addrTel = r.addrTel; // 原本 E 欄整格留著，拆錯時對照
      if (out[k]) upd++; else add++;
      out[k] = nw;
    }
    return { cards: out, upd, add };
  }
  root.Crm = { render, list, FIELDS, splitAddrTel, mergeBook };
})(window);
