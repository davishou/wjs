/* 銷售分析 — 介面邏輯 */
(function () {
  const { DIMS, MEASURES, ymDiff, ymLabel, dayLabel, dayNum } = window.EngineMeta;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('dv.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('dv.' + k, JSON.stringify(v)); } catch (e) { /* 無法儲存時忽略 */ } },
  };

  // ---------- 數字格式 ----------
  const nf0 = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 0 });
  const nf1 = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 1 });
  const nfq = new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 });
  const nf2 = new Intl.NumberFormat('zh-TW', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  const fmt = {
    money: (v) => v == null ? '—' : nf0.format(Math.round(v)),
    money2: (v) => v == null ? '—' : nf2.format(v),
    int: (v) => v == null ? '—' : nf0.format(v),
    qty: (v) => v == null ? '—' : nfq.format(v), // 數量：半打（0.5）等小數要照實顯示（2026-12-11 使用者發現 0.5 被顯示成 1）
    pct: (v) => v == null || !isFinite(v) ? '—' : nf1.format(v * 100) + '%',
    big: (v) => {
      if (v == null) return '—';
      const a = Math.abs(v);
      if (a >= 1e8) return nf2.format(v / 1e8) + ' 億';
      if (a >= 1e4) return nf0.format(v / 1e4) + ' 萬';
      return nf0.format(v);
    },
    axis: (v) => (Math.abs(v) >= 1e8 ? nf1.format(v / 1e8) + '億' : Math.abs(v) >= 1e4 ? nf0.format(v / 1e4) + '萬' : nf0.format(v)),
    ym: ymLabel,
  };
  const fmtOf = (key) => (MEASURES.find((m) => m.key === key) || {}).fmt || 'int';
  const dimLabel = (k) => (DIMS.find((d) => d.key === k) || {}).label || k;
  const repName = (r) => (r ? '業務 ' + r : '（未填）');

  function toast(msg, ms = 2600) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
  }

  // ---------- 狀態 ----------
  const S = {
    E: null, raw: null, vault: null, locked: false, meta: null, // meta：分類表、固定費用、應收帳款（存在加密的資料裡）
    demo: false, // 正在看示範資料（只在記憶體，絕不存檔）
    report: Object.assign({ year: null }, store.get('report', {})), slide: 0,
    ymMode: store.get('ymMode', 'date'), // 月份依據：'date' 實際出貨／退貨日期（預設）、'ord' 單號
    dash: Object.assign({ period: 'ytd', rankDim: 'ck', rankSort: 'net', cmp: 'quarter' }, store.get('dash', {})), // vault.key 只放記憶體，不會存下來
    today: { date: null }, // 今日頁選的日期（不存，每次開啟看最新一天）
    cmp: Object.assign({ metric: 'net', gran: 'month', vs: 'yoy', filters: {}, ab: { by: 'rep' } }, store.get('cmp', {})),
    rep: Object.assign({ sel: null, q: '' }, store.get('rep', {})),
    span: Object.assign({ p: 'r12', from: 0, to: 0 }, store.get('span', {})), // 業務、客戶、商品共用的期間（js/period.js）
    board: Object.assign({ opt: 'A', period: 'ytd', metric: 'net' }, store.get('board', {})),
    view: 'home', app: 'home', // 一打開在主選單（2026-11-18 使用者要求：主選單是自己的一個功能，黑色） // 目前在哪一個應用：sales 銷售分析、ar 應收實收帳款、buy 進貨分析
    BE: null, // 進貨分析的計算（js/buy.js，資料在 S.meta.buy）
    bspan: Object.assign({ p: 'r12', from: 0, to: 0 }, store.get('bspan', {})), // 進貨分析各頁共用的期間
    buyV: { q: '', all: false, sort: { key: 'net', dir: -1 } }, buyP: { q: '', all: false, sort: { key: 'net', dir: -1 } }, buyO: { q: '', kind: 'all' },
    ref: store.get('ref', null),
    pivot: store.get('pivot', { src: 'all', rows: ['region'], col: 'year', measures: ['sales', 'returns', 'net', 'margin'], filters: {}, from: 0, to: 0, mode: 'agg' }),
    pvSort: null,
    cust: { idle: 'all', q: '', filters: {}, sort: { key: 'sales', dir: -1 } },
    prod: { idle: 'all', q: '', filters: {}, level: 'style', metric: 'net', sort: { key: 'sales', dir: -1 } },
  };
  const refYm = () => (S.ref && S.E && S.E.ymIndex.has(S.ref) ? S.ref : S.E ? S.E.maxYm : 0);

  // 篩選物件：{dimKey: [codes]} -> engine 的 Set
  const toDims = (f) => { const o = {}; for (const k in f) if (f[k] && f[k].length) o[k] = new Set(f[k]); return o; };

  // ---------- 主題 ----------
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('dv.look', t); } catch (e) { /* */ }
    $$('#themePick button').forEach((b) => b.classList.toggle('on', b.dataset.theme === t));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = { indigo: '#26437A', night: '#0E1726', market: '#13805F' }[t];
    if (S.E) setTimeout(() => { if (['overview', 'board', 'dashboard', 'compare', 'reps', 'report'].includes(S.view)) renderView(); }, 30);
  }

  // ---------- 導覽 ----------
  const VIEWS = ['home', 'overview', 'board', 'dashboard', 'compare', 'reps', 'customers', 'products', 'recv', 'recvA', 'buy', 'buyV', 'buyP', 'buyO', 'report', 'data', ...Plans.VIEWS];
  // 兩個「應用」分開（2026-11-11 使用者要求，像 Odoo 的首頁）：銷售分析（藍）、應收實收帳款（黃）。
  // 首頁、資料與設定兩邊共用，沿用目前所在的應用；其他頁面決定是哪一個應用。左側選單只顯示目前應用的頁面。
  const AR_VIEWS = ['recv', 'recvA'];
  const BUY_VIEWS = Buy.VIEWS; // 進貨分析（紅、工廠圖示，2026-11-17）
  function setApp(app) {
    S.app = app; store.set('app', app);
    document.body.dataset.app = app;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && app === 'home') meta.content = '#16191e';
    else if (meta && app === 'ar') meta.content = '#b88a00';
    else if (meta && app === 'buy') meta.content = '#a61e1e';
    else if (meta && Plans.BY[app]) meta.content = Plans.BY[app].deep;
    else if (meta) meta.content = { indigo: '#26437A', night: '#0E1726', market: '#13805F' }[document.documentElement.dataset.theme] || '#26437A';
    const P = Plans.BY[app]; // 規劃中的功能（庫存、薪資打卡、全球化、研發、行銷）：顏色跟著各自的顏色
    document.body.classList.toggle('plan-app', !!P);
    if (P) { document.body.style.setProperty('--pa', P.color); document.body.style.setProperty('--pa-deep', P.deep); }
    $('#navPlan').innerHTML = P ? Plans.navHtml(app, esc) : ''; // 左邊欄位：這個功能的頁面＋「建議」（2026-11-27）
    $('#nmPlan').textContent = P ? P.name : '';
    document.title = app === 'home' ? 'WJ商業系統' : 'WJ商業系統・' + (P ? P.name : app === 'ar' ? '應收實收帳款' : app === 'buy' ? '進貨分析' : '銷售分析'); // 分頁／程式視窗標題（2026-11-18 使用者要求：系統名稱在前）
  }
  function go(view, { boot = false } = {}) {
    if (!VIEWS.includes(view)) view = 'home';
    // 還沒有資料：首頁可以開（2026-11-17 使用者在新電腦按「所有功能」以為壞了）；其他頁面帶到資料與設定，並說明原因。剛打開網站時直接到資料與設定
    if (!S.E && view !== 'data' && (boot || (view !== 'home' && (view === 'pivot' || !Plans.appOf(view))))) { // 規劃中的功能沒有資料也能看
      if (!boot && view !== 'home') toast('這台裝置還沒有資料。請先在「更新資料」匯入（電腦），或開啟資料包（手機）；想先看看畫面可以按「看示範資料」', 6000);
      view = 'data';
    }
    if (AR_VIEWS.includes(view)) setApp('ar');
    else if (BUY_VIEWS.includes(view)) setApp('buy');
    else if (Plans.appOf(view)) setApp(Plans.appOf(view));
    else if (view === 'home') setApp('home'); // 主選單是自己的一個功能（黑色側欄）
    else if (view !== 'data') setApp('sales');
    else setApp(S.app); // 資料與設定：沿用目前所在的功能
    S.view = view;
    document.body.dataset.view = view; // 每一頁有自己的顏色（繽紛風格）
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + view; });
    $$('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.view === view));
    if (location.hash.slice(1) !== view) history.replaceState(null, '', '#' + view);
    renderView();
    window.scrollTo(0, 0);
  }
  function renderView() {
    if (S.view === 'home') { renderHome(); return; }
    if (S.view === 'pivot') { if (S.E) renderPivot(); else renderData(); return; } // 樞紐分析：主選單的玫瑰金方塊（2026-12-15 從銷售分析拉出來）
    if (Plans.appOf(S.view)) { // 庫存系統、客戶管理、規劃中的功能
      $$('.plan-view').forEach((s) => { if (s.id !== 'view-' + S.view) s.innerHTML = ''; }); // 同一套 id 只留一份
      if (/^inv/.test(S.view) && S.view !== 'invIdea') Inv.render(invCtx(), S.view);
      else if (S.view === 'crm') Crm.render(crmCtx());
      else if (/^fin/.test(S.view) && S.view !== 'finIdea') Fin.render(finCtx(), S.view);
      else if (S.view === 'credit') { if (S.E) Credit.render({ ...buyCtx(), toast, saveMetaLight }); else $('#creditBody').innerHTML = '<div class="panel"><p class="empty">還沒有資料。到「資料與設定」匯入銷售資料（或按「看示範資料」）就能算信用額度。</p></div>'; }
      else Plans.render(S.view, { S, $, esc, go });
      return;
    }
    if (!S.E) { renderData(); return; }
    (({ overview: renderToday, board: renderBoard, dashboard: renderDashboard, compare: renderCompare, reps: renderReps, report: renderReport, customers: renderCustomers, products: renderProducts, recv: () => Recv.renderEntry(recvCtx()), recvA: () => Recv.renderAnalysis(recvCtx()),
      buy: () => Buy.renderHome(buyCtx()), buyV: () => Buy.renderVend(buyCtx()), buyP: () => Buy.renderProd(buyCtx()), buyO: () => Buy.renderOrders(buyCtx()), data: renderData })[S.view] || renderToday)();
  }

  // ---------- 表格元件 ----------
  // cols: [{key,label,fmt?,n?,render?(row), cls?}] ; opts: {sort, onSort, onRow, limit, foot}
  function table(el, cols, rows, opts = {}) {
    const limit = opts.limit || 300;
    let shown = Math.min(rows.length, limit);
    const head = opts.headHtml || ('<tr>' + cols.map((c) => {
      const s = opts.sort && opts.sort.key === c.key;
      return `<th class="${c.n ? 'n' : ''} ${s ? 'sorted' + (opts.sort.dir > 0 ? ' asc' : '') : ''} ${c.cls || ''}" data-k="${esc(c.key)}">${esc(c.label)}</th>`;
    }).join('') + '</tr>');
    const cell = (c, r) => {
      const v = c.get ? c.get(r) : r[c.key];
      const html = c.render ? c.render(r, v) : esc(c.fmt ? fmt[c.fmt](v) : v);
      return `<td class="${c.n ? 'n' : ''} ${c.cls || ''}">${html}</td>`;
    };
    const body = (from, to) => { let h = ''; for (let i = from; i < to; i++) h += `<tr class="${opts.onRow ? 'click' : ''}" data-i="${i}">${cols.map((c) => cell(c, rows[i])).join('')}</tr>`; return h; };
    if (!rows.length) { el.innerHTML = `<div class="empty">${opts.empty || '沒有符合條件的資料'}</div>`; return; }
    el.innerHTML = `<table class="dt"><thead>${head}</thead><tbody>${body(0, shown)}</tbody>${opts.foot ? `<tfoot>${opts.foot}</tfoot>` : ''}</table>` +
      (rows.length > shown ? `<div class="more"><span>顯示 ${nf0.format(shown)} / ${nf0.format(rows.length)} 筆</span><button class="btn">再顯示 ${limit} 筆</button><button class="btn" data-all>全部顯示</button></div>` : '');
    const tb = $('tbody', el);
    const more = $('.more', el);
    if (more) {
      more.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        const to = b.hasAttribute('data-all') ? rows.length : Math.min(rows.length, shown + limit);
        tb.insertAdjacentHTML('beforeend', body(shown, to)); shown = to;
        if (shown >= rows.length) more.remove(); else $('span', more).textContent = `顯示 ${nf0.format(shown)} / ${nf0.format(rows.length)} 筆`;
      });
    }
    if (opts.onSort) $('thead', el).addEventListener('click', (e) => { const th = e.target.closest('th[data-k]'); if (th) opts.onSort(th.dataset.k); });
    if (opts.onRow) tb.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) opts.onRow(rows[+tr.dataset.i]); });
  }
  function sortRows(rows, sort, getter) {
    if (!sort) return rows;
    const g = getter || ((r) => r[sort.key]);
    const coll = new Intl.Collator('zh-Hant', { numeric: true });
    return rows.slice().sort((a, b) => {
      const x = g(a), y = g(b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * sort.dir;
      return coll.compare(String(x), String(y)) * sort.dir;
    });
  }
  function toggleSort(cur, key) { return cur && cur.key === key ? { key, dir: -cur.dir } : { key, dir: -1 }; }
  const monthsCell = (v, kind, max = 24) => {
    const cls = kind === 'idle' ? (v <= 2 ? 'idle-0' : v <= 5 ? 'idle-1' : 'idle-2') : '';
    const w = Math.max(2, Math.min(60, (v / max) * 60));
    return `<span class="months ${cls}">${nf0.format(v)}<i style="width:${w}px"></i></span>`;
  };

  // ---------- 存檔、整份備份、太久沒動自動上鎖（2026-12-16 使用者要求）----------
  let busy = 0, busyAt = 0; // 正在存檔或背景處理中：先不要上鎖（最多等 10 分鐘，卡住的不算）
  async function saveVault(v, buf) {
    busy++; busyAt = Date.now();
    try { await Dataset.Vault.save(v, buf); store.set('chg', Date.now()); } finally { busy--; }
  }
  // 整份備份 = 資料包（銷售、進貨、收款、盤點、客戶資料卡、年報…全部都在）。只在 localStorage 記「什麼時候」，不記內容
  const dayGap = (t) => { const a = new Date(t), b = new Date(); return Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5); };
  const agoText = (n) => (n <= 0 ? '今天' : n === 1 ? '昨天' : `${nf0.format(n)} 天前`);
  const BK_DAYS = 7;
  function packState() {
    const b = store.get('bk', null), chg = store.get('chg', 0);
    if (!b || !b.at) return { cls: 'bad', v: '還沒有紀錄', d: '請先備份一次' };
    const n = dayGap(b.at), dirty = chg > b.at, v = agoText(n);
    if (!dirty) return { cls: 'good', v, d: b.how === 'open' ? '從資料包開啟，之後沒有修改' : '之後沒有修改' };
    return n >= BK_DAYS ? { cls: 'bad', v, d: '之後有修改，該備份了' } : { cls: '', v, d: '之後有修改' };
  }
  const markPack = (how) => store.set('bk', { at: Date.now(), how });
  async function exportPack(pw, name) {
    const copy = S.raw.slice(0);
    const d = await runWorker({ type: 'pack', buf: copy, password: pw }, [copy]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([d.pack], { type: 'application/octet-stream' }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    markPack('export');
    return d.pack.byteLength;
  }
  async function backupNow() {
    if (demoBlock()) return;
    if (!S.raw || !S.vault) { toast('還沒有資料可以備份'); return; }
    if (recvTimer) await saveRecv(true);
    const n = new Date(), name = `WJ備份_${n.getFullYear() - 1911}${String(n.getMonth() + 1).padStart(2, '0')}${String(n.getDate()).padStart(2, '0')}.dvp`;
    let pw = '';
    const v = await ask({
      title: '備份全部資料', submit: '備份',
      desc: '<p>把全部資料（銷售、進貨、收款、盤點、客戶資料、年報、設定）存成一個加密的檔案，<strong>用現在的開啟密碼上鎖</strong>。</p>' +
        '<p>存好後，請再複製一份到<strong>別的地方</strong>（隨身碟或另一台電腦），這台電腦壞掉才救得回來。</p>' +
        '<p class="hint">要還原時：「資料與設定」→「手機與其他電腦」→ 步驟 2，輸入密碼、選這個檔案。</p>',
      fields: [{ name: 'pw', label: '開啟密碼', autocomplete: 'current-password' }],
      validate: async (x) => { try { await Dataset.Vault.open(x.pw); } catch (er) { return er.code === 'BAD_PASSWORD' ? '開啟密碼不正確' : er.message; } pw = x.pw; return ''; },
    });
    if (!v) return;
    try { const size = await exportPack(pw, name); toast(`已備份成「${name}」（${(size / 1e6).toFixed(1)} MB），記得再複製一份到別的地方`, 7000); } catch (err) { toast('備份失敗：' + err.message, 6000); }
    pw = ''; if (S.view === 'home') renderHome();
  }

  // 太久沒動自動上鎖：最後 1 分鐘在畫面上方提醒，動一下就取消。上鎖 = 重新載入（金鑰和資料都從記憶體清掉）
  const LOCK_MIN = [5, 10, 15, 30, 60, 0];
  const lockMin = () => { const m = store.get('autoLock', 15); return LOCK_MIN.includes(m) ? m : 15; };
  let lastAct = Date.now(), locking = false;
  const lockable = () => !!S.vault && !S.locked && !S.demo && lockMin() > 0;
  const lockHold = () => (busy > 0 && Date.now() - busyAt < 600000) || document.body.classList.contains('presenting'); // 正在匯入／存檔、或開會投影：先不鎖
  function lockTick() {
    const bar = $('#lockWarn'); if (!bar || locking) return;
    if (!lockable()) { bar.hidden = true; return; }
    if (lockHold()) { lastAct = Date.now(); bar.hidden = true; return; }
    const left = lockMin() * 60000 - (Date.now() - lastAct);
    if (left <= 0) { autoLock(); return; }
    bar.hidden = left > 60000;
    if (left <= 60000) bar.textContent = `太久沒動，${Math.ceil(left / 1000)} 秒後自動上鎖。動一下滑鼠或點一下畫面就取消。`;
  }
  function lockActive() { // 先看是不是已經超過時間（電腦睡眠、手機切回來），超過就上鎖，不能因為點了一下就重新計時
    if (locking) return;
    if (lockable() && !lockHold() && Date.now() - lastAct >= lockMin() * 60000) { autoLock(); return; }
    lastAct = Date.now(); const bar = $('#lockWarn'); if (bar && !bar.hidden) bar.hidden = true;
  }
  async function autoLock() {
    if (locking) return; locking = true;
    $('.shell').hidden = true; $('#drawer').hidden = true; if ($('#dlg').open) $('#dlg').close(); // 先把畫面蓋掉，再存檔
    try {
      const dr = Inv.draft(S); // 盤點打到一半的數字
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // 正在打的那一格也算數
      if (dr) await saveInv({ draft: dr });
      if (recvTimer) await saveRecv(true);
      for (let i = 0; i < 100 && (busy > 0 || bkBusy); i++) await new Promise((r) => setTimeout(r, 100));
    } catch (e) { console.warn('上鎖前存檔失敗'); }
    try { sessionStorage.setItem('dv.back', S.view); } catch (e) { /* 開鎖後回主選單 */ }
    location.reload();
  }
  function bindAutoLock() {
    ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach((ev) => window.addEventListener(ev, lockActive, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) lockTick(); });
    window.addEventListener('pageshow', lockTick);
    setInterval(lockTick, 1000);
    const sel = $('#autoLock');
    sel.innerHTML = LOCK_MIN.map((m) => `<option value="${m}">${m ? `${m} 分鐘沒動就上鎖` : '不要自動上鎖'}</option>`).join('');
    sel.value = String(lockMin());
    sel.addEventListener('change', () => { store.set('autoLock', +sel.value); lastAct = Date.now(); toast(+sel.value ? `${sel.value} 分鐘沒動就會自動上鎖` : '已關閉自動上鎖'); });
  }
  window.__idle = (ms) => { lastAct = Date.now() - ms; lockTick(); }; // 測試用
  window.__act = lockActive;

  // 首頁：每一份資料到哪一天（日期打錯、比今天還晚的不算）
  function latestDay(dates) {
    const n = new Date(), today = (n.getFullYear() - 1911) * 10000 + (n.getMonth() + 1) * 100 + n.getDate();
    let m = 0; for (let i = 0; i < dates.length; i++) { const d = dates[i]; if (d > m && d <= today) m = d; }
    return m;
  }
  const rocGap = (d) => dayGap(new Date(Math.floor(d / 10000) + 1911, Math.floor(d / 100) % 100 - 1, d % 100).getTime());
  function homeInfo() {
    const cell = (k, v, d, cls = '', act = '') => `<${act ? `button type="button" data-act="${act}"` : 'div'} class="hi ${cls}"><small>${k}</small><b>${esc(v)}</b><span>${esc(d)}</span></${act ? 'button' : 'div'}>`;
    const upto = (k, dates, maxYm) => { const d = latestDay(dates); if (!d) return cell(k, ymLabel(maxYm), '沒有實際日期'); const g = rocGap(d); return cell(k, dayLabel(d), agoText(g), g > 40 ? 'warn' : ''); };
    const R = S.meta && S.meta.recv ? S.meta.recv.rows : [], p = packState();
    return upto('銷售資料到', S.E.ds.num.date, S.E.maxYm) +
      (S.BE ? upto('進貨資料到', S.BE.c.date, S.BE.maxYm) : '') +
      (R.length ? cell('應收登記到', ymLabel(Math.max(...R.map((r) => r.ym))), '帳款月份') : '') +
      (S.demo ? '' : cell('上次備份', p.v, p.d + '・按這裡備份', p.cls, 'backup'));
  }

  // ---------- CSV ----------
  // ---------- 應收帳款（js/recv.js）----------
  // 資料放在 S.meta.recv，跟銷售資料一起加密存檔；每次修改後 0.8 秒存一次（離開頁面前也會存）
  function custList() {
    if (!S.E) return [];
    if (S.E._custList) return S.E._custList;
    const res = S.E.customers({}, refYm());
    S.E._custList = res.list.map((c) => ({ code: c.code, name: c.name, region: c.region, rep: c.rep, ck: c.ck }));
    S.E._custByCode = new Map(S.E._custList.map((c) => [c.code, c]));
    return S.E._custList;
  }
  let recvTimer = null, recvSaving = null;
  function saveRecv(now) {
    clearTimeout(recvTimer);
    const run = async () => {
      if (!S.raw) return;
      S.raw = Dataset.withMeta(S.raw, S.meta);
      if (S.demo || !S.vault) return;
      recvSaving = saveVault(S.vault, S.raw); await recvSaving; recvSaving = null;
      const n = document.getElementById('recvSaved'); if (n) n.textContent = '已加密儲存 ' + new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' });
      await runBackup(false);
    };
    if (now) return run();
    recvTimer = setTimeout(() => { recvTimer = null; run(); }, 800);
  }
  window.addEventListener('pagehide', () => { if (recvTimer) saveRecv(true); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && recvTimer) saveRecv(true); });
  window.__saveRecvNow = () => saveRecv(true); // 測試用

  // ---------- 應收帳款自動備份（js/recv-backup.js）----------
  // 使用者在電腦的 Chrome／Edge 選一個檔案，之後每次存收款資料就自動寫一份「要開啟密碼的 Excel」進去。
  // 金鑰組（S.meta.recvBk）跟著資料加密保存；檔案位置（FileSystemFileHandle）存在這台裝置的 IndexedDB，不含資料內容
  const BK_HANDLE = 'recvBkHandle';
  let bkHandle = null, bkNeed = false, bkBusy = null, bkAgain = false, bkErr = '';
  const bkSupported = () => typeof window.showSaveFilePicker === 'function';
  async function bkGetHandle() {
    if (bkHandle) return bkHandle;
    try { bkHandle = (await Dataset.idbGet(BK_HANDLE)) || null; } catch (e) { bkHandle = null; }
    return bkHandle;
  }
  const bkAt = () => { try { return localStorage.getItem('dv.recvBkAt') || ''; } catch (e) { return ''; } };
  function bkWhen(iso) {
    if (!iso) return '';
    const d = new Date(iso), now = new Date(), t = d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
    return d.toDateString() === now.toDateString() ? '今天 ' + t : `${d.getMonth() + 1}/${d.getDate()} ${t}`;
  }
  function bkPaint() {
    const b = document.getElementById('rcBackup'); if (!b) return;
    const on = !!(S.meta && S.meta.recvBk);
    let txt = '自動備份：未設定', warn = false;
    if (on && !bkHandle) txt = '自動備份：這台電腦還沒設定';
    else if (on && bkNeed) { txt = '⚠ 按這裡繼續自動備份'; warn = true; }
    else if (on && bkErr) { txt = '⚠ 自動備份失敗'; warn = true; }
    else if (on) txt = bkAt() ? '已自動備份 ' + bkWhen(bkAt()) : '自動備份：已設定';
    b.textContent = txt; b.classList.toggle('warn', warn); b.classList.toggle('on', on && !warn && !!bkHandle);
  }
  // 頁面打開時：只查權限、不跳視窗（Chrome 要按一下才能再要權限）
  async function bkCheck() {
    const h = S.meta && S.meta.recvBk ? await bkGetHandle() : null;
    if (h && h.queryPermission) { try { bkNeed = (await h.queryPermission({ mode: 'readwrite' })) !== 'granted'; } catch (e) { bkNeed = true; } }
    bkPaint();
  }
  async function runBackup(interactive) {
    if (S.demo || !S.meta || !S.meta.recvBk || !S.meta.recv) return false;
    const h = await bkGetHandle(); if (!h) { bkPaint(); return false; }
    if (bkBusy) { bkAgain = true; return bkBusy; }
    bkBusy = (async () => {
      try {
        let p = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }) : 'granted';
        if (p !== 'granted' && interactive && h.requestPermission) p = await h.requestPermission({ mode: 'readwrite' });
        if (p !== 'granted') { bkNeed = true; return false; }
        bkNeed = false;
        const plain = RecvBackup.buildBook({ rows: S.meta.recv.rows, rates: S.meta.recvRates || {}, extra: { rv: S.meta.recv.v || 1, itemSets: S.meta.recvItemSets || null }, calc: Recv.calc, groupDiffs: Recv.groupDiffs, at: new Date() });
        const out = await RecvBackup.encrypt(plain, S.meta.recvBk); plain.fill(0);
        const w = await h.createWritable(); await w.write(out); await w.close();
        try { localStorage.setItem('dv.recvBkAt', new Date().toISOString()); } catch (e) { /* 只是顯示用 */ }
        bkErr = '';
        return true;
      } catch (e) { bkErr = (e && e.message) || String(e); return false; } finally { bkPaint(); }
    })();
    const r = await bkBusy; bkBusy = null;
    if (bkAgain) { bkAgain = false; return runBackup(false); }
    return r;
  }
  async function bkSetup() {
    let h;
    try {
      h = await window.showSaveFilePicker({ suggestedName: '應收帳款備份.xlsx', types: [{ description: 'Excel 活頁簿', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] } }] });
    } catch (e) { if (e && e.name !== 'AbortError') toast('沒辦法選檔案：' + e.message, 6000); return; }
    let keys = null;
    const v = await ask({
      title: '設定自動備份', submit: '開始自動備份',
      desc: `<p>備份檔：<strong>${esc(h.name)}</strong></p><p>之後每次改完收款資料，網站會自動把最新的資料寫進這個 Excel。</p>` +
        '<p>這個 Excel 會加密，<strong>用 Excel 打開時要輸入網站的開啟密碼</strong>。請再輸入一次開啟密碼：</p>',
      fields: [{ name: 'pw', label: '開啟密碼', autocomplete: 'current-password' }],
      validate: async (x) => {
        try { await Dataset.Vault.open(x.pw); } catch (er) { return er.code === 'BAD_PASSWORD' ? '開啟密碼不正確' : er.message; }
        keys = await RecvBackup.makeKeys(x.pw);
        return '';
      },
    });
    if (!v || !keys) return;
    S.meta = S.meta || {}; if (!S.meta.recv) S.meta.recv = { v: 1, rows: [] };
    S.meta.recvBk = keys; bkHandle = h; bkNeed = false; bkErr = '';
    try { await Dataset.idbSet(BK_HANDLE, h); } catch (e) { /* 存不了位置：這次開著的期間照樣備份 */ }
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* 不支援就算了 */ }
    await saveRecv(true);
    toast(bkErr ? '備份失敗：' + bkErr : `已設定自動備份，已存到「${h.name}」`, 6000);
  }
  async function bkClick() {
    if (demoBlock()) return;
    if (!S.vault) { toast('請先匯入資料、設定開啟密碼'); return; }
    if (!bkSupported()) {
      await ask({ title: '應收帳款自動備份', fields: [], submit: '知道了',
        desc: '<p>這個瀏覽器不能自動寫檔（iPhone、Safari 都不行）。請用<strong>電腦上的 Chrome 或 Edge</strong> 打開網站再設定。</p><p>在這台裝置上，可以用「資料與設定」→「匯出資料包」備份。</p>' });
      return;
    }
    const h = S.meta && S.meta.recvBk ? await bkGetHandle() : null;
    if (h && bkNeed) { const ok = await runBackup(true); toast(ok ? '已繼續自動備份' : '沒有拿到寫入這個檔案的權限。可以再按一次，或「換一個檔案」', 6000); return; }
    if (h) {
      const v = await ask({ title: '應收帳款自動備份', fields: [], submit: '立刻備份一次', alt: '換一個檔案', cancel: '關閉',
        desc: `<p>每次改完收款資料，會自動存到 <strong>${esc(h.name)}</strong>（加密，打開要輸入開啟密碼）。</p>` +
          `<p>最後一次備份：${bkAt() ? esc(bkWhen(bkAt())) : '還沒有'}</p>` + (bkErr ? `<p class="warn">上次失敗：${esc(bkErr)}</p>` : '') +
          '<p class="hint">要還原時：收款登記 →「匯入應收帳款 Excel」選這個檔案，輸入開啟密碼。</p>' });
      if (!v) return;
      if (!v.alt) { const ok = await runBackup(true); toast(ok ? '已備份' : '備份失敗：' + bkErr, 6000); return; }
    }
    await bkSetup();
  }
  // 匯入原本的「客戶應收帳款明細表」Excel：檔案裡有的月份整月取代
  async function importRecv(file) {
    if (demoBlock()) return;
    let pw = null;
    if (await isCfbFile(file)) { const r = await askImportPasswords(file.name, true, false, ''); if (!r) return; pw = r.xlsPw; }
    let d;
    try { d = await runWorker({ type: 'recvBook', file, password: pw }, []); } catch (err) { worker && worker.terminate(); worker = null; toast('讀取失敗：' + err.message, 6000); return; }
    const res = d.recv;
    if (res.backup) { await restoreRecvBackup(file, res.backup); return; }
    if (!res.rows.length) { toast('這個 Excel 裡找不到「客戶應收帳款明細表」的資料（要有「代號」「應收帳款」「實收金額」等表頭）', 7000); return; }
    S.meta = S.meta || {}; if (!S.meta.recv) S.meta.recv = { v: 2, rows: [] };
    res.rows.forEach(Recv.normRow); // Excel 的 7 個調整欄 → 一行一行的調整
    const R = S.meta.recv, ms = new Set(res.months);
    const had = R.rows.filter((r) => ms.has(r.ym)).length;
    const bad = [...Recv.groupDiffs(res.rows).values()].filter((d) => Math.abs(d) >= 0.5).length; // 同一位客戶同月的幾行合起來算
    const v = await ask({ title: '匯入應收帳款', desc: `<p>「${esc(file.name)}」：${res.blocks} 個表、${nf0.format(res.rows.length)} 筆，月份 ${res.months.map(ymLabel).join('、')}。</p>` +
      (had ? `<p>這些月份網站裡已經有 ${nf0.format(had)} 筆，匯入後會<strong>整月換成檔案裡的內容</strong>。</p>` : '') +
      (bad ? `<p class="warn">其中 ${bad} 位客戶（同一個月的幾行合起來）應收淨額和實收＋調整對不上，匯入後會標紅，可以在收款登記裡改。</p>` : '<p>每一位客戶都對得上（同一個月的幾行合起來算）。</p>'), fields: [], submit: '匯入' });
    if (!v) return;
    R.rows = R.rows.filter((r) => !ms.has(r.ym)).concat(res.rows.map((r) => ({ ...r, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), src: 'xls' })));
    S.recvYm = res.months[res.months.length - 1];
    await saveRecv(true);
    toast(`已匯入 ${nf0.format(res.rows.length)} 筆應收帳款，已加密保存`);
    go('recv');
  }
  // 自動備份的 Excel：用「網站還原用」那張的完整資料整份還原（含支票、折率、備註）
  async function restoreRecvBackup(file, B) {
    const ms = [...new Set(B.rows.map((r) => r.ym))].sort((a, b) => a - b);
    const cur = S.meta && S.meta.recv ? S.meta.recv.rows.length : 0;
    const v = await ask({ title: '從自動備份還原應收帳款', fields: [], submit: '整份還原',
      desc: `<p>「${esc(file.name)}」是網站的自動備份，備份時間 ${esc(bkWhen(B.at))}：${nf0.format(B.rows.length)} 筆${ms.length ? '，月份 ' + ms.map(ymLabel).join('、') : ''}。</p>` +
        (cur ? `<p>網站裡現在的 ${nf0.format(cur)} 筆收款資料會<strong>整份換成備份的內容</strong>。</p>` : '') });
    if (!v) return;
    S.meta = S.meta || {};
    S.meta.recv = { v: B.rv || 1, rows: B.rows }; // 舊版（v1）的調整欄，打開收款登記時會自動轉成一行一行
    S.meta.recvRates = B.rates || {};
    if (B.itemSets) S.meta.recvItemSets = B.itemSets;
    if (ms.length) S.recvYm = ms[ms.length - 1];
    await saveRecv(true);
    toast(`已還原 ${nf0.format(B.rows.length)} 筆應收帳款，已加密保存`);
    go('recv');
  }
  // ---------- 首頁（主選單，原本叫所有功能）----------
  function renderHome() {
    const has = !!S.E;
    const pend = has ? Recv.carryPending(recvCtx(), Infinity).filter((h) => !h.done) : []; // 上期未結清（不足、保留、溢入）還沒帶進下個月的
    $('#homeSub').textContent = has ? (S.demo ? '目前看的是示範資料（假的）' : '') : '還沒有載入資料，先到「資料與設定」匯入。';
    $('#homeInfo').hidden = !has; $('#homeInfo').innerHTML = has ? homeInfo() : '';
    $('#homeInfo').onclick = (e) => { if (e.target.closest('[data-act=backup]')) backupNow(); };
    const SALES = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="17" width="5" height="11" rx="1.5"/><rect x="11.5" y="10" width="5" height="18" rx="1.5"/><rect x="19" y="5" width="5" height="23" rx="1.5"/><path d="M26 21h3v7h-3z" opacity=".5"/></svg>';
    const AR = '<svg viewBox="0 0 32 32" aria-hidden="true"><text x="16" y="25" text-anchor="middle" font-size="26" font-weight="800" font-family="Arial, sans-serif">$</text></svg>';
    const GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.8a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.6 7.6 0 0 0 1.7 1L11 21h4l.4-2.8a7.6 7.6 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>';
    $('#homeApps').innerHTML = `
      <a class="app-tile sales" href="#overview" data-go="overview"><span class="app-ic">${SALES}</span><b>銷售分析</b><small>今月、比較、業務、客戶、商品、報告</small></a>
      <a class="app-tile ar" href="#recv" data-go="recv"><span class="app-ic">${AR}</span><b>應收實收帳款</b><small>收款登記、應收分析、支票到期</small>${pend.length ? `<span class="app-badge" title="上次登記的不足、保留、溢入，還沒帶進下個月">${pend.length} 筆未結清</span>` : ''}</a>
      <a class="app-tile buy" href="#buy" data-go="buy"><span class="app-ic">${Buy.FACTORY}</span><b>進貨分析</b><small>廠商進貨、退回廠商、進貨成本</small>${S.BE ? '' : '<span class="app-badge soft">還沒有資料</span>'}</a>
      <a class="app-tile set" href="#data" data-go="data"><span class="app-ic">${GEAR}</span><b>資料與設定</b><small>匯入、資料包、密碼、介面風格</small></a>`;
    $('#homeMini').innerHTML = Plans.miniTiles(esc);
    $('#homeMini').onclick = (e) => { const a = e.target.closest('[data-go]'); if (!a) return; e.preventDefault(); go(a.dataset.go); };
    $('#homeApps').onclick = (e) => { const a = e.target.closest('[data-go]'); if (!a) return; e.preventDefault(); if (a.dataset.go === 'recv') setApp('ar'); else if (a.dataset.go === 'buy') setApp('buy'); else if (a.dataset.go !== 'data') setApp('sales'); go(a.dataset.go); };
  }

  // ---------- 進貨分析（js/buy.js）----------
  function buildBE() {
    const B = S.meta && S.meta.buy;
    S.BE = B && B.n ? new Buy.BuyEngine(B, S.meta, { ymMode: S.ymMode }) : null;
    if (S.BE && S.bspan.p === 'custom' && !(S.BE.ymIndex.has(S.bspan.from) && S.BE.ymIndex.has(S.bspan.to))) S.bspan.p = 'r12';
  }
  function buyColor(dim, label) {
    if (dim !== 'vend') return colorOf(dim, label);
    const BE = S.BE; if (!BE) return 'c1';
    if (!BE._vlist) BE._vlist = [...BE.vname.keys()].sort((a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true }));
    return Charts.PAL[Math.max(0, BE._vlist.indexOf(label)) % Charts.PAL.length];
  }
  const soldCache = new Map();
  const buyCtx = () => ({ S, $, $$, esc, fmt, nf0, Charts, table, sortRows, toggleSort, store, openDrawer, kpiHtml, downloadCsv, colorOf: buyColor, rerender: renderView,
    // 同期淨賣出件數（銷售分析的資料），依款號
    soldByStyle(R) {
      if (!S.E) return null;
      const k = S.E.ds.n + '|' + JSON.stringify(R.f);
      if (!soldCache.has(k)) { soldCache.clear(); soldCache.set(k, new Map(S.E.pivot({ rows: ['style'], cols: null, measures: ['netQty'], filter: { ...R.f } }).rows.map((r) => [r.labels[0], r.vals[0][0]]))); }
      return soldCache.get(k);
    },
    soldMonthly(style, months) {
      if (!S.E) return null;
      const code = S.E.dim('style').labels.indexOf(style); if (code < 0) return null;
      const m = new Map(S.E.pivot({ rows: ['ym'], cols: null, measures: ['netQty'], filter: { dims: { style: new Set([code]) } } }).rows.map((r) => [r.labels[0], r.vals[0][0]]));
      return months.map((v) => m.get(ymLabel(v)) || 0);
    },
  });

  // ---------- 庫存系統（js/inv.js）----------
  // 有銷售、進貨資料才算；資料或盤點改了就重算（快取在 S.INV）
  function invData() {
    if (!S.E || !S.BE) return null;
    const key = S.E.ds.n + '|' + S.BE.n + '|' + S.ymMode + '|' + JSON.stringify((S.meta && S.meta.inv) || {}).length + '|' + ((S.meta && S.meta.inv && S.meta.inv._t) || 0);
    if (!S.INV || S.INV.key !== key || S.INV.E !== S.E || S.INV.BE !== S.BE) S.INV = { key, E: S.E, BE: S.BE, I: Inv.build(S.E, S.BE, S.meta) };
    return S.INV.I;
  }
  async function saveInv(patch) { await saveMetaLight({ inv: { ...((S.meta && S.meta.inv) || {}), ...patch, _t: Date.now() } }); }
  // 只改設定（盤點、額度…），不重算銷售資料：直接加密存起來
  async function saveMetaLight(patch) {
    S.meta = { ...(S.meta || {}), ...patch };
    if (S.raw) S.raw = Dataset.withMeta(S.raw, S.meta);
    if (S.E && S.E.ds) S.E.ds.meta = S.meta;
    if (!S.demo && S.vault && S.raw) await saveVault(S.vault, S.raw);
  }
  // 客戶明細用：這位客戶的信用額度（js/credit.js）
  function creditOf(code) {
    if (!S.E) return null;
    if (!S._credit || S._credit.E !== S.E || S._credit.meta !== S.meta) S._credit = { E: S.E, meta: S.meta, map: new Map(Credit.compute(S.E, S.meta).list.map((x) => [x.code, x])) };
    return S._credit.map.get(String(code || '').trim()) || null;
  }
  // 匯入客戶資料表 Excel（2026-12-02）：在背景讀檔，畫面這邊合進客戶資料卡、問過再存
  async function importCust(file) {
    if (!S.E) { toast('請先匯入銷售資料（或看示範資料）'); return; }
    let pw = null;
    if (await isCfbFile(file)) { const r = await askImportPasswords(file.name, true, false, ''); if (!r) return; pw = r.xlsPw; }
    let d;
    toast('正在讀取客戶資料…', 60000);
    try {
      d = await Promise.race([runWorker({ type: 'custBook', file, password: pw }, []),
        new Promise((_, rej) => setTimeout(() => rej(new Error('讀太久沒有回應，請重新整理頁面後再試一次')), 90000))]);
    } catch (err) { worker && worker.terminate(); worker = null; toast('讀取失敗：' + (err.code === 'OLD_XLS' ? '這是舊版 .xls，請用 Excel 打開後「另存新檔」成 .xlsx 再匯入' : err.message), 8000); return; }
    toast('讀完了', 1500);
    const res = d.cust;
    if (!res.rows.length) { toast(`這個 Excel 的「${res.sheet || '最後一個工作表'}」裡找不到客戶（B 欄要是客戶代碼、C 欄客戶名）`, 7000); return; }
    const C = (S.meta && S.meta.crm && S.meta.crm.cards) || {};
    const m = Crm.mergeBook(C, res.rows);
    const sold = new Set(S.E.ds.str.cust.dict.map((x) => String(x || '').trim()));
    const noSale = res.rows.filter((r) => !sold.has(String(r.code).trim())).length;
    const ex = res.rows.find((r) => r.addrTel) || res.rows[0], sp = Crm.splitAddrTel(ex.addrTel);
    const v = await ask({ title: '匯入客戶資料', fields: [], submit: '匯入',
      desc: `<p>「${esc(file.name)}」工作表「${esc(res.sheet)}」：<b>${nf0.format(res.rows.length)}</b> 位客戶。</p>
        <p>其中 ${nf0.format(res.rows.length - noSale)} 位網站已有交易紀錄${noSale ? `、${nf0.format(noSale)} 位還沒有（一樣會列在客戶基本資料）` : ''}。${m.upd ? `${nf0.format(m.upd)} 位已經有資料卡：Excel 有的欄位會換成 Excel 的，你自己填的付款條件、備註、拜訪紀錄不會動。` : ''}</p>
        <p class="hint">地址和電話會自動拆開，例如 ${esc(ex.code)}：地址「${esc(sp.addr || '—')}」、電話「${esc(sp.phone || '—')}」。拆錯的可以在資料卡裡改，原本那格也會留著對照。</p>
        <p class="hint">只在這台電腦的瀏覽器裡處理，加密存起來，不會傳到任何地方。</p>` });
    if (!v) return;
    await saveMetaLight({ crm: { ...((S.meta && S.meta.crm) || {}), cards: m.cards, book: { at: Date.now(), n: res.rows.length } } });
    toast(`已匯入 ${nf0.format(res.rows.length)} 位客戶的基本資料，已加密保存`);
    if (S.view === 'crm') renderView();
  }
  // 匯入年報 Excel（2026-12-02，年度三大報表）
  async function importFin(file) {
    if (!S.E) { toast('請先匯入銷售資料（或看示範資料）'); return; }
    let pw = null;
    if (await isCfbFile(file)) { const r = await askImportPasswords(file.name, true, false, ''); if (!r) return; pw = r.xlsPw; }
    toast('正在讀取年報…', 60000);
    let d;
    try {
      d = await Promise.race([runWorker({ type: 'finBook', file, password: pw }, []),
        new Promise((_, rej) => setTimeout(() => rej(new Error('讀太久沒有回應，請重新整理頁面後再試一次')), 90000))]);
    } catch (err) { worker && worker.terminate(); worker = null; toast('讀取失敗：' + (err.code === 'OLD_XLS' ? '這是舊版 .xls，請用 Excel 打開後「另存新檔」成 .xlsx 再匯入' : err.message), 8000); return; }
    toast('讀完了', 1500);
    const g = d.fin, yl = (o) => Object.keys(o || {}).sort().join('、') || '沒有';
    if (!g.found.length) { toast(`找不到「年報表」「應收帳款總表」「費用」這幾張工作表（檔案裡是：${g.sheets.join('、')}）`, 9000); return; }
    const nb = Object.values(g.ar).reduce((t, b) => t + b.length, 0);
    const v = await ask({ title: '匯入年報', fields: [], submit: '匯入',
      desc: `<p>「${esc(file.name)}」讀到：</p><ul><li>年報表：${yl(g.pl)} 年</li><li>應收帳款總表：${yl(g.ar)} 年（共 ${nf0.format(nb)} 個業務／地區）</li><li>費用：${yl(g.exp)} 年</li></ul>
        <p class="hint">檔案裡有的年份會整年換成這次的；其他年份不動。只在這台電腦的瀏覽器裡處理，加密保存，不會傳到任何地方。</p>` });
    if (!v) return;
    await saveMetaLight({ fin: Fin.merge(S.meta && S.meta.fin, g, file.name) });
    toast('已匯入年報，已加密保存');
    if (/^fin/.test(S.view)) renderView();
  }
  const finCtx = () => ({ ...buyCtx(), go, toast, saveMetaLight, importFin, colorOf });
  const crmCtx = () => ({ ...buyCtx(), go, toast, saveMetaLight, creditOf, custColor, importCust });
  const invCtx = () => ({ ...buyCtx(), go, toast, inv: invData, saveInv, colorOf });

  const recvCtx = () => ({ S, E: S.E, $, $$, esc, fmt, nf0, ymLabel, Charts, table, go, downloadCsv, saveRecv, importRecv, custList, bkClick, bkCheck, bkPaint, custByCode: () => { custList(); return S.E ? S.E._custByCode : new Map(); } });

  function downloadCsv(name, header, rows) {
    const q = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const text = '﻿' + [header, ...rows].map((r) => r.map(q).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = name + '.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  // ---------- 多選篩選（浮動選單）----------
  function openPicker(anchor, dimKey, selected, onApply, scopeFilter, eng) { // eng：預設銷售資料；樞紐分析用接了廠商進貨的那一份
    const E = eng || S.E;
    const pop = $('#popover');
    const d = E.dim(dimKey);
    // 計算每個值的筆數（依目前其他篩選）
    const idx = E.select(scopeFilter || {});
    const cnt = new Float64Array(d.labels.length);
    for (let j = 0; j < idx.length; j++) cnt[d.codes[idx[j]]]++;
    let opts = [];
    for (let c = 0; c < d.labels.length; c++) if (cnt[c] > 0 || selected.includes(c)) opts.push(c);
    if (dimKey === 'rep') opts.sort((a, b) => (+d.labels[a] || 999) - (+d.labels[b] || 999));
    else if (!d.ordered) { const coll = new Intl.Collator('zh-Hant', { numeric: true }); opts.sort((a, b) => coll.compare(d.labels[a], d.labels[b])); }
    const sel = new Set(selected);
    const label = (c) => (dimKey === 'rep' ? repName(d.labels[c]) : d.labels[c] || '（空白）');
    pop.innerHTML = `<header><strong>${esc(dimLabel(dimKey))}</strong><input type="search" placeholder="搜尋…" autofocus></header><div class="opts"></div>
      <footer><span class="row"><button class="btn" data-a="all">全選顯示的</button><button class="btn" data-a="none">清除</button></span><button class="btn primary" data-a="ok">套用</button></footer>`;
    const list = $('.opts', pop), inp = $('input', pop);
    const draw = () => {
      const q = inp.value.trim().toLowerCase();
      const shown = []; for (const c of opts) { if (!q || String(label(c)).toLowerCase().includes(q)) { shown.push(c); if (shown.length >= 400) break; } }
      list.innerHTML = shown.map((c) => `<label><input type="checkbox" value="${c}" ${sel.has(c) ? 'checked' : ''}><span>${esc(label(c))}</span><small>${nf0.format(cnt[c])}</small></label>`).join('') +
        (shown.length >= 400 ? '<p class="hint" style="padding:0 10px">只顯示前 400 項，請用搜尋縮小範圍</p>' : '') || '<p class="empty">沒有符合的項目</p>';
      list._shown = shown;
    };
    draw();
    inp.addEventListener('input', draw);
    list.addEventListener('change', (e) => { const c = +e.target.value; if (e.target.checked) sel.add(c); else sel.delete(c); });
    pop.onclick = (e) => {
      const a = e.target.closest('[data-a]'); if (!a) return;
      if (a.dataset.a === 'all') { list._shown.forEach((c) => sel.add(c)); draw(); }
      if (a.dataset.a === 'none') { sel.clear(); draw(); }
      if (a.dataset.a === 'ok') { closePop(); onApply([...sel]); }
    };
    pop.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left)) + 'px';
    const top = r.bottom + h + 8 < innerHeight ? r.bottom + 6 : r.top - h - 6;
    pop.style.top = Math.max(12, Math.min(innerHeight - h - 12, top)) + 'px';
    setTimeout(() => inp.focus(), 0);
  }
  function closePop() { $('#popover').hidden = true; }
  document.addEventListener('mousedown', (e) => { const p = $('#popover'); if (!p.hidden && !p.contains(e.target) && !e.target.closest('.chip,select.add')) closePop(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePop(); closeDrawer(); } });

  // 篩選標籤列：filters = {dim:[codes]}
  function renderFilterChips(box, addSel, filters, dims, onChange, scopeFn, eng) {
    const keys = Object.keys(filters).filter((k) => filters[k] && filters[k].length);
    box.innerHTML = keys.map((k) => {
      const d = (eng || S.E).dim(k); const codes = filters[k];
      const names = codes.slice(0, 2).map((c) => (k === 'rep' ? repName(d.labels[c]) : d.labels[c] || '（空白）')).join('、') + (codes.length > 2 ? ` 等 ${codes.length} 項` : '');
      return `<span class="chip" data-k="${k}"><b>${esc(dimLabel(k))}</b><span>${esc(names)}</span><button class="x" aria-label="移除篩選">✕</button></span>`;
    }).join('');
    addSel.innerHTML = '<option value="">' + (addSel.dataset.ph || '＋ 篩選') + '</option>' + dims.filter((k) => !keys.includes(k)).map((k) => `<option value="${k}">${esc(dimLabel(k))}</option>`).join('');
    box.onclick = (e) => {
      const chip = e.target.closest('.chip'); if (!chip) return;
      const k = chip.dataset.k;
      if (e.target.closest('.x')) { delete filters[k]; onChange(); return; }
      openPicker(chip, k, filters[k] || [], (codes) => { filters[k] = codes; onChange(); }, scopeFn ? scopeFn(k) : {}, eng);
    };
    addSel.onchange = () => {
      const k = addSel.value; if (!k) return;
      openPicker(addSel, k, [], (codes) => { if (codes.length) filters[k] = codes; addSel.value = ''; onChange(); }, scopeFn ? scopeFn(k) : {}, eng);
    };
  }

  // =====================================================
  // 基準月選單（儀表板、業務、資料與設定共用）
  // =====================================================
  function fillRefSelect(sel) {
    const E = S.E; const ref = refYm();
    sel.innerHTML = E.ymList.slice().reverse().map((y) => `<option value="${y}" ${y === ref ? 'selected' : ''}>${ymLabel(y)}</option>`).join('');
    sel.onchange = () => { S.ref = +sel.value; store.set('ref', S.ref); renderView(); };
  }
  // 圖的顏色跟著名稱，不跟著名次：同一個區域、大類、業務在每張圖都是同一個顏色（--c1～--c8）
  const COLOR_ORDER = { region: ['大台北地區', '桃竹苗', '中部', '南部', '其他地區'], big: ['男', '女', '童', '百貨', '配件', '未分類', '（未匯入分類表）'] };
  const REP_SWAP = [[6, 21]];
  function colorOf(dim, label) {
    const E = S.E; if (!E) return 'c1';
    E._colors = E._colors || {};
    let list = COLOR_ORDER[dim] || E._colors[dim];
    if (!list) {
      list = E.pivot({ rows: [dim], cols: null, measures: ['net'], filter: {} }).rows.map((r) => r.labels[0]);
      if (dim === 'rep') list.sort((a, b) => (+a || 9e9) - (+b || 9e9) || String(a).localeCompare(String(b)));
      else list.sort((a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true }));
      E._colors[dim] = list;
    }
    // 使用者自己挑的業務顏色（2026-11-27，「資料與設定」→「業務的顏色」）
    if (dim === 'rep' && S.meta && S.meta.repColors) { const c = S.meta.repColors[String(+label || label)]; if (c) return c; }
    let i = list.indexOf(label);
    if (i < 0 && COLOR_ORDER[dim]) i = list.length + (String(label).length % 3);
    // 使用者指定互換顏色的業務（2026-11-05：業務 6 和業務 21）；業務代號 06 和 6 視為同一位
    if (dim === 'rep') for (const [a, b] of REP_SWAP) {
      const n = +label, other = n === a ? b : n === b ? a : null;
      if (other == null) continue;
      const j = list.findIndex((x) => +x === other);
      if (j >= 0) i = j;
    }
    return Charts.PAL[Math.max(0, i) % Charts.PAL.length];
  }
  window.__colorOf = colorOf;
  // 客戶的顏色 = 客戶所在區域的顏色（客戶代號第一碼判斷區域），每張客戶的圖都一樣
  const custColor = (ck) => (S.E ? colorOf('region', Dataset.regionOf(S.E.ds.str.ck.dict[ck] || '')) : 'c1');
  // 頁面共用的工具
  const baseCtx = () => ({ colorOf, custColor,
    S, E: S.E, fmt, nf0, nf1, esc, $, $$, table, Charts, refYm, repName, toast, toDims, renderFilterChips,
    openCustomer, openProduct, drill: dashDrill, goRep, rerender: renderView, saveSpan: () => store.set('span', S.span),
  });
  function goRep(rep) { S.rep.sel = rep; S.rep.q = ''; store.set('rep', S.rep); go('reps'); }

  // =====================================================
  // 今日（js/today.js）
  // =====================================================
  function renderToday() {
    window.__today = Today.render(baseCtx()); // 測試用
  }
  // =====================================================
  // 比較（js/compare.js）
  // =====================================================
  function renderBoard() {
    window.__board = Board.render({ ...baseCtx(), save: () => store.set('board', S.board) }); // 測試用
  }
  function renderCompare() {
    window.__cmp = Compare.render({ ...baseCtx(), save: () => store.set('cmp', S.cmp) }); // 測試用
  }
  // =====================================================
  // 業務（js/reps.js）
  // =====================================================
  function renderReps() {
    fillRefSelect($('#rsRef'));
    window.__reps = Reps.render({ ...baseCtx(), save: () => store.set('rep', S.rep) }); // 測試用
  }
  function bindReps() {
    const inp = $('#rsSearch');
    // 從選單挑到或打完整名稱 → 直接看那位業務；其他 → 篩選下面的列表
    const find = (q) => {
      const list = S.E.pivot({ rows: ['rep'], cols: null, measures: ['rows'], filter: {} }).rows.map((r) => r.labels[0]);
      const t = q.trim().toLowerCase(); if (!t) return { exact: null, hits: list };
      const exact = list.find((r) => repName(r).toLowerCase() === t || String(r).toLowerCase() === t);
      return { exact, hits: list.filter((r) => repName(r).toLowerCase().includes(t)) };
    };
    let tm;
    inp.addEventListener('input', () => {
      clearTimeout(tm);
      tm = setTimeout(() => {
        const { exact } = find(inp.value);
        if (exact != null) { S.rep.sel = exact; S.rep.q = ''; } else { S.rep.sel = null; S.rep.q = inp.value; }
        store.set('rep', S.rep); const pos = inp.selectionStart; renderReps(); if (document.activeElement !== inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch (e) { /* */ } }
      }, 250);
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const { exact, hits } = find(inp.value);
      const r = exact != null ? exact : hits.length === 1 ? hits[0] : null;
      if (r != null) { clearTimeout(tm); S.rep.sel = r; S.rep.q = ''; store.set('rep', S.rep); renderReps(); } else if (!hits.length) toast('找不到這位業務');
    });
  }
  function gotoIdle(which) {
    if (which === 'cust-idle') { S.cust.idle = '3-5'; S.cust.sort = { key: 'sales', dir: -1 }; go('customers'); }
    else { S.prod.idle = '6-11'; go('products'); }
  }

  // =====================================================
  // 儀表板（計算與版面在 js/dashboard.js）
  // =====================================================
  function renderDashboard() {
    fillRefSelect($('#dbRef'));
    $('#dbPeriod').innerHTML = Dashboard.PERIODS.map((p) => `<button data-v="${p.v}" class="${p.v === S.dash.period ? 'on' : ''}">${p.label}</button>`).join('');
    const ctx = {
      S, E: S.E, fmt, nf0, nf1, esc, $, $$, table, Charts, refYm, repName, toast, after: [],
      saveDash: () => store.set('dash', S.dash),
      saveMeta: async (patch) => { await saveMeta(patch); renderDashboard(); },
      openCustomer, openProduct, gotoIdle, drill: dashDrill, colorOf, goRep, custColor,
    };
    window.__dash = Dashboard.render(ctx); // 測試用：儀表板算出的數字
    ctx.after.forEach((f) => f());
    $('#dbSub').textContent = `只列出要處理的事。以 ${ymLabel(refYm())} 為基準月；總數和排名在「比較」，開會用的在「圖表報告」。`;
  }
  // =====================================================
  // 圖表報告（計算與版面在 js/report.js）：簡報模式、列印／存成 PDF
  // =====================================================
  function renderReport() {
    const ctx = { S, E: S.E, fmt, nf0, nf1, esc, $, $$, refYm, repName, drill: dashDrill, colorOf, custColor };
    window.__report = Report.render(ctx); // 測試用
    S.reportRedraw = window.__report.redraw;
    if (document.body.classList.contains('presenting')) showSlide();
  }
  function showSlide() {
    const cards = $$('#rpBody .rp-card'); if (!cards.length) return;
    S.slide = Math.max(0, Math.min(cards.length - 1, S.slide));
    cards.forEach((c, i) => c.classList.toggle('on', i === S.slide));
    $('#rpCount').textContent = `${S.slide + 1} / ${cards.length}`;
    $('#rpPrevSlide').disabled = S.slide === 0; $('#rpNextSlide').disabled = S.slide === cards.length - 1;
    if (cards[S.slide].id === 'rpMonthly' && S.reportRedraw) setTimeout(S.reportRedraw, 30); // 圖的大小跟著畫面重畫
  }
  function startPresent() {
    document.body.classList.add('presenting'); S.slide = 0; closeDrawer();
    const el = document.documentElement;
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    showSlide();
  }
  function endPresent() {
    if (!document.body.classList.contains('presenting')) return;
    document.body.classList.remove('presenting');
    $$('#rpBody .rp-card').forEach((c) => c.classList.remove('on'));
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    if (S.reportRedraw) setTimeout(S.reportRedraw, 30);
  }
  function bindReport() {
    $('#rpYear').addEventListener('change', (e) => { S.report.year = +e.target.value; S.report.vs = null; store.set('report', S.report); renderReport(); }); // 換年度時，對照年度回到前一年
    $('#rpVs').addEventListener('change', (e) => { S.report.vs = +e.target.value || null; store.set('report', S.report); renderReport(); });
    $('#rpPresent').addEventListener('click', startPresent);
    $('#rpEnd').addEventListener('click', endPresent);
    $('#rpPrevSlide').addEventListener('click', () => { S.slide--; showSlide(); });
    $('#rpNextSlide').addEventListener('click', () => { S.slide++; showSlide(); });
    document.addEventListener('keydown', (e) => {
      if (!document.body.classList.contains('presenting')) return;
      if (['ArrowRight', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); S.slide++; showSlide(); }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); S.slide--; showSlide(); }
      else if (e.key === 'Escape') endPresent();
    });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) endPresent(); });
    let x0 = null; // 手機左右滑換頁
    $('#view-report').addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    $('#view-report').addEventListener('touchend', (e) => {
      if (x0 == null || !document.body.classList.contains('presenting')) return;
      const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) { S.slide += dx < 0 ? 1 : -1; showSlide(); }
    });
    // 列印／存成 PDF：深色風格先換成明亮的再印，印完換回來
    $('#rpPrint').addEventListener('click', () => {
      const th = document.documentElement.dataset.theme, dark = th === 'night';
      if (dark) { document.documentElement.dataset.theme = 'indigo'; renderReport(); }
      setTimeout(() => { window.print(); if (dark) { document.documentElement.dataset.theme = th; renderReport(); } }, 60);
    });
    Report.bindTips($('#rpBody'));
  }

  // 從儀表板點進去：客戶、款號開明細；其他到樞紐分析
  function dashDrill(dim, code, label) {
    if (dim === 'ck') { const c = S.E.customers({}, refYm()).list.find((x) => x.ck === code); if (c) openCustomer(c); return; }
    if (dim === 'style') { const p = S.E.products({}, refYm(), 'style').list.find((x) => x.code === label); if (p) openProduct(p, 'style'); return; }
    const rows = dim === 'rep' || dim === 'region' ? ['ck'] : ['style'];
    S.pivot = { ...S.pivot, mode: 'agg', src: 'all', rows, col: 'year', measures: ['net', 'netProfit', 'margin', 'retRate'], filters: { [dim]: [code] } };
    savePivot(); go('pivot');
  }

  // =====================================================
  // 樞紐分析
  // =====================================================
  const PRESETS = [
    // 客戶＋廠商（要有廠商進貨資料才出現）
    { buy: 1, name: '款號：進多少、賣多少', rows: ['style'], col: null, measures: ['inNetPcs', 'netQty', 'gapPcs', 'inNet', 'net'] },
    { buy: 1, name: '每月：進貨和銷售', rows: ['ym'], col: null, measures: ['inNet', 'net', 'inNetPcs', 'netQty'] },
    { buy: 1, name: '類別：進價和售價', rows: ['cat'], col: null, measures: ['inAvg', 'avgPrice', 'inNet', 'net'] },
    { buy: 1, name: '大類 × 年：進貨和銷售', rows: ['big'], col: 'year', measures: ['inNet', 'net'] },
    { buy: 1, name: '廠商 × 年', rows: ['vend'], col: 'year', measures: ['inNet'] },
    { buy: 1, name: '廠商排行', rows: ['vend'], col: null, measures: ['inAmt', 'bkAmt', 'inNet', 'inNetPcs', 'inOrders'] },
    { buy: 1, name: '廠商 × 款號', rows: ['vend', 'style'], col: null, measures: ['inNetPcs', 'inAvg', 'inNet'] },
    { name: '區域 × 年', rows: ['region'], col: 'year', measures: ['sales', 'returns', 'net', 'margin'] },
    { name: '業務員 × 年', rows: ['rep'], col: 'year', measures: ['net', 'custs'] },
    { name: '類別 × 年 退貨率', rows: ['cat'], col: 'year', measures: ['sales', 'retRate'] },
    { name: '客戶排行', rows: ['ck'], col: null, measures: ['sales', 'returns', 'net', 'margin', 'orders'] },
    { name: '每月趨勢', rows: ['ym'], col: null, measures: ['sales', 'returns', 'net', 'profit', 'margin', 'custs'] },
    { name: '客戶 × 類別', rows: ['ck', 'cat'], col: null, measures: ['sales', 'soldQty', 'returns'] },
    { name: '商品排行', rows: ['sku2'], col: null, measures: ['soldQty', 'retQty', 'sales', 'retRate', 'custs'] },
    { name: '月份 × 年（季節性）', rows: ['month'], col: 'year', measures: ['net'] },
    { name: '大類 × 年', rows: ['big'], col: 'year', measures: ['net', 'netProfit', 'margin', 'retRate'] },
    { name: '季度總毛利率、退貨率', rows: ['quarter'], col: null, measures: ['net', 'margin', 'retRate'] },
    { name: '款號 × 尺寸', rows: ['style'], col: 'size', measures: ['soldQty'] },
  ];
  const PIVOT_DIMS = DIMS.map((d) => d.key);
  const isBuyM = (k) => (MEASURES.find((m) => m.key === k) || {}).buy || false; // false 客戶、true 廠商、'both' 兩邊都要

  // 銷售＋廠商進貨接在一起的那一份（js/xpivot.js），第一次打開樞紐分析才做；沒有進貨資料就是原本的銷售資料
  function pivotE() {
    if (!S.XE || S.XE.E !== S.E || S.XE.BE !== S.BE) S.XE = { E: S.E, BE: S.BE, X: XPivot.build(S.E, S.BE) };
    return S.XE.X;
  }
  // 目前的設定用得到哪幾種資料。pick：正在選這個篩選的值（不管數值、不管它自己原本選的）
  function pivotScope(pick) {
    const p = S.pivot, det = p.mode === 'detail';
    const fs = Object.keys(p.filters).filter((k) => k !== pick && p.filters[k] && p.filters[k].length);
    const dims = [...(det ? [] : [...p.rows, ...(p.col ? [p.col] : [])]), ...fs, ...(pick ? [pick] : [])];
    return XPivot.scope({ src: p.src, dims, measures: det || pick ? null : p.measures, hasBuy: !!S.BE, isBuy: isBuyM });
  }
  function pivotFilter(pick) {
    const p = S.pivot, dims = toDims(p.filters); if (pick) delete dims[pick];
    const canon = pivotE().ds.canon || {}; for (const k in dims) if (canon[k]) dims[k] = new Set([...dims[k]].map((c) => canon[k][c] ?? c)); // 同名的類別（3 和 03）併在一起
    return { srcSet: pivotScope(pick).set, ymFrom: p.from || 0, ymTo: p.to || 0, dims };
  }
  function savePivot() { store.set('pivot', S.pivot); }
  // 設定整理：沒有進貨資料時拿掉廠商的項目；選的數值在這個分組下全部沒有意義（例如依廠商分組、只選了淨銷售額）就加上有意義的
  function tidyPivot() {
    const p = S.pivot;
    if (!S.BE) {
      p.rows = p.rows.filter((k) => k !== 'vend'); if (p.col === 'vend') p.col = null; delete p.filters.vend;
      p.measures = p.measures.filter((k) => !isBuyM(k)); if (/^buy/.test(p.src)) p.src = 'all';
    }
    if (!p.measures.length) p.measures = ['net'];
    if (p.mode === 'detail') return;
    const sc = pivotScope();
    if (p.measures.every((k) => sc.na.has(k))) {
      for (const add of [['net'], ['inNet', 'inNetPcs']]) {
        const t = XPivot.scope({ src: p.src, dims: [...p.rows, ...(p.col ? [p.col] : []), ...Object.keys(toDims(p.filters))], measures: add, hasBuy: !!S.BE, isBuy: isBuyM });
        if (!t.na.size) { p.measures = p.measures.concat(add); break; }
      }
    }
  }
  function pivotNote() {
    const p = S.pivot, sc = pivotScope();
    if (!S.BE) return '匯入廠商進貨（JMSINC、JMSIBK）以後，這裡可以把進貨和銷售放在一起比。';
    if (sc.saleDim && sc.buyDim) return `「${dimLabel(sc.saleDim)}」只有客戶那邊有，「${dimLabel(sc.buyDim)}」只有廠商那邊有，兩個不能一起用，請拿掉一個。`;
    if (p.mode === 'detail') return '點一筆，看那一整張原始單。' + (sc.saleDim && p.src === 'all' ? `用了「${dimLabel(sc.saleDim)}」篩選，所以只列客戶的單。` : sc.buyDim && p.src === 'all' ? '用了「廠商」篩選，所以只列廠商的單。' : '');
    const t = [];
    if (sc.na.size) {
      if (sc.saleDim) t.push(`廠商進貨沒有分「${dimLabel(sc.saleDim)}」，所以廠商的數字顯示「—」。`);
      else if (sc.buyDim) t.push('客戶的銷售資料沒有記是哪家廠商的貨，所以客戶的數字顯示「—」。');
      else t.push('目前的「資料來源」只選了一部分，用不到的數字顯示「—」。');
    }
    if (p.measures.includes('gapPcs') && !sc.na.has('gapPcs')) t.push('「進 − 賣」= 淨進貨件數 − 淨賣出件數，是這段期間的粗估，不是庫存。');
    return t.join('');
  }

  function renderPivotConfig() {
    tidyPivot();
    const p = S.pivot, E = pivotE(), has = !!S.BE, okDim = (k) => has || k !== 'vend';
    const preset = (buy) => PRESETS.map((x, i) => (!!x.buy === buy ? `<button data-i="${i}">${esc(x.name)}</button>` : '')).join('');
    $('#pvPresets').innerHTML = has ? `<small class="pv-grp">客戶＋廠商</small>${preset(true)}<small class="pv-grp">客戶</small>${preset(false)}` : preset(false);
    $$('#pvSrc .pv-buy').forEach((x) => { x.hidden = !has; });
    $('#pvNote').textContent = pivotNote();
    $$('#pvSrc button').forEach((b) => b.classList.toggle('on', b.dataset.v === p.src || (!S.BE && p.src === 'all' && b.dataset.v === 'cust')));
    $$('#pvMode button').forEach((b) => b.classList.toggle('on', b.dataset.v === p.mode));
    $('.pivot-layout').classList.toggle('detail', p.mode === 'detail');
    const opt = (sel, val, first) => first + E.ymList.map((y) => `<option value="${y}" ${y === val ? 'selected' : ''}>${ymLabel(y)}</option>`).join('');
    $('#pvFrom').innerHTML = opt($('#pvFrom'), p.from, '<option value="0">最早</option>');
    $('#pvTo').innerHTML = opt($('#pvTo'), p.to, '<option value="0">最新</option>');
    // 列
    $('#pvRows').innerHTML = p.rows.map((k, i) => `<span class="chip" data-i="${i}"><span>${esc(dimLabel(k))}</span>${i > 0 ? '<button class="mv" data-mv="up" title="往前移">↑</button>' : ''}<button class="x" aria-label="移除">✕</button></span>`).join('') || '<span class="hint">未分組時顯示總計</span>';
    $('#pvAddRow').innerHTML = '<option value="">＋ 加入分組</option>' + PIVOT_DIMS.filter((k) => okDim(k) && !p.rows.includes(k) && k !== p.col).map((k) => `<option value="${k}">${esc(dimLabel(k))}</option>`).join('');
    $('#pvCol').innerHTML = '<option value="">不展開</option>' + PIVOT_DIMS.filter((k) => okDim(k) && !p.rows.includes(k) && !['ord', 'sku', 'ck', 'cust', 'cname', 'day'].includes(k)).map((k) => `<option value="${k}" ${p.col === k ? 'selected' : ''}>${esc(dimLabel(k))}</option>`).join('');
    const chk = (buy) => MEASURES.filter((m) => (m.buy || false) === buy).map((m) => `<label><input type="checkbox" value="${m.key}" ${p.measures.includes(m.key) ? 'checked' : ''}>${esc(m.label)}</label>`).join('');
    $('#pvMeasures').innerHTML = has ? `<small class="pv-grp">廠商（進貨）</small>${chk(true)}<small class="pv-grp">兩邊一起</small>${chk('both')}<small class="pv-grp">客戶（銷售）</small>${chk(false)}` : chk(false);
    const fAdd = $('#pvAddFilter'); fAdd.dataset.ph = '＋ 加入篩選';
    renderFilterChips($('#pvFilters'), fAdd, p.filters, PIVOT_DIMS.filter((k) => okDim(k) && k !== 'ym' && k !== 'day'), () => { savePivot(); renderPivot(); },
      (k) => pivotFilter(k), E);
  }

  function bindPivot() {
    $('#pvPresets').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const x = PRESETS[+b.dataset.i];
      Object.assign(S.pivot, { rows: x.rows.slice(), col: x.col, measures: x.measures.slice(), mode: 'agg', ...(x.buy || /^buy/.test(S.pivot.src) ? { src: 'all' } : {}) });
      S.pvSort = null; savePivot(); renderPivot();
    });
    $('#pvSrc').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.pivot.src = b.dataset.v; savePivot(); renderPivot(); });
    $('#pvMode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.pivot.mode = b.dataset.v; savePivot(); renderPivot(); });
    $('#pvFrom').addEventListener('change', (e) => { S.pivot.from = +e.target.value; savePivot(); renderPivot(); });
    $('#pvTo').addEventListener('change', (e) => { S.pivot.to = +e.target.value; savePivot(); renderPivot(); });
    $('#pvAddRow').addEventListener('change', (e) => { if (!e.target.value) return; S.pivot.rows.push(e.target.value); S.pvSort = null; savePivot(); renderPivot(); });
    $('#pvCol').addEventListener('change', (e) => { S.pivot.col = e.target.value || null; S.pvSort = null; savePivot(); renderPivot(); });
    $('#pvRows').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip'); if (!chip) return; const i = +chip.dataset.i;
      if (e.target.closest('.x')) S.pivot.rows.splice(i, 1);
      else if (e.target.closest('[data-mv]')) { const r = S.pivot.rows; [r[i - 1], r[i]] = [r[i], r[i - 1]]; } else return;
      S.pvSort = null; savePivot(); renderPivot();
    });
    $('#pvMeasures').addEventListener('change', () => {
      S.pivot.measures = $$('#pvMeasures input:checked').map((i) => i.value);
      savePivot(); renderPivot();
    });
    let st; $('#pvSearch').addEventListener('input', () => { clearTimeout(st); st = setTimeout(renderPivotResult, 200); });
    $('#pvExport').addEventListener('click', exportPivot);
  }

  let lastPivot = null, lastPivotRows = null;
  function renderPivot() { renderPivotConfig(); renderPivotResult(); }

  // 搜尋（2026-12-15 使用者：依區域分組時打 6863 找不到）：找每一筆資料的商品代號、款號、客戶、廠商、類別、單號。全形數字也認得
  const pivotQ = () => $('#pvSearch').value.normalize('NFKC').trim().toLowerCase();
  // 一層一層找，前面找到就不再往後（2026-12-15：7600 不可以連單號裡剛好有 7600 的單都算進來）：
  //   exact 款號或商品代號完全一樣 → product 商品代號有這幾個字 → name 客戶、廠商、類別 → ord 單號
  const SEARCH = [['exact', ['style', 'sku'], (x, q) => x === q], ['product', ['sku'], (x, q) => x.includes(q)], ['name', ['cust', 'cname', 'ck', 'vend', 'cat'], (x, q) => x.includes(q)], ['ord', ['ord'], (x, q) => x.includes(q)]];
  function searchIdx(E, idx, q, kinds) {
    const ds = E.ds;
    for (const [kind, keys, test] of SEARCH) {
      if (kinds && !kinds.includes(kind)) continue;
      const hit = keys.filter((k) => ds.str[k]).map((k) => [ds.str[k].codes, ds.str[k].dict.map((x) => test(String(x).normalize('NFKC').toLowerCase(), q))]).filter(([, h]) => h.some(Boolean));
      if (!hit.length) continue;
      const out = idx.filter((i) => hit.some(([c, h]) => h[c[i]]));
      if (out.length) return { idx: out, kind };
    }
    return { idx: idx.subarray(0, 0), kind: '' };
  }
  function searchNote(E, q, kind) {
    if (kind !== 'exact') return { product: `只算商品代號有「${q}」的資料。`, name: `只算客戶、廠商或類別有「${q}」的資料。`, ord: `只算單號有「${q}」的資料。` }[kind];
    const more = E.ds.str.style.dict.filter((x) => { const t = String(x).normalize('NFKC').toLowerCase(); return t !== q && t.includes(q); });
    return `只算商品「${q}」的資料。` + (more.length ? `另外有 ${more.length} 個款號也有這幾個字（${more.slice(0, 5).join('、')}${more.length > 5 ? '…' : ''}），沒有算進來。` : '');
  }
  // 找不到時說明原因：是被篩選／期間／資料來源擋住，還是真的沒有
  function pivotEmpty(q) {
    if (!q) return '沒有符合條件的資料，試著放寬篩選或期間。';
    const n = searchIdx(pivotE(), pivotE().select({}), q).idx.length;
    return n ? `「${esc(q)}」有 ${nf0.format(n)} 筆資料，但被目前的篩選、期間、資料來源或分組擋住了。<br><button class="btn" id="pvLoose">清掉篩選和期間，再找一次</button>` : `所有資料裡都沒有「${esc(q)}」（找過商品代號、款號、客戶、廠商、類別、單號）。`;
  }
  function bindLoose() {
    const b = $('#pvLoose'); if (!b) return;
    b.onclick = () => { Object.assign(S.pivot, { filters: {}, from: 0, to: 0, src: 'all' }); savePivot(); renderPivot();
      if ($('#pvLoose')) { S.pivot.mode = 'detail'; savePivot(); renderPivot(); } }; // 還是被分組擋住（例如依廠商分組、但這款只有銷售）→ 看詳細
  }
  function renderPivotResult() {
    const p = S.pivot, E = pivotE();
    $('#pvNote').textContent = pivotNote();
    const box = $('#pvTable');
    if (p.mode === 'detail') return renderDetail();
    let res;
    try { res = E.pivot({ rows: p.rows, cols: p.col, measures: p.measures, filter: pivotFilter(), na: pivotScope().na }); } catch (err) {
      if (err.message !== 'TOO_BIG') throw err;
      lastPivot = null;
      $('#pvMeta').textContent = '';
      box.innerHTML = `<div class="empty"><strong>組合太大，無法一次顯示</strong><br>這個組合會產生約 ${nf0.format(err.groups)} 列 × ${nf0.format(err.cols)} 欄。<br>請減少一層分組、把「欄（橫向展開）」改成項目較少的欄位（例如年份、區域），或先加入篩選縮小範圍。</div>`;
      return;
    }
    lastPivot = res;
    const q = pivotQ();
    let rows = res.rows;
    if (q) {
      const low = (l) => String(l).normalize('NFKC').toLowerCase(), all = E.select(pivotFilter());
      const named = rows.filter((r) => r.labels.some((l) => low(l).includes(q)));
      let f = named.some((r) => r.labels.some((l) => low(l) === q)) && !p.rows.some((k) => ['style', 'sku', 'sku2'].includes(k)) ? null : searchIdx(E, all, q, ['exact']); // 打完整的款號 → 就是找那個商品
      if ((!f || !f.idx.length) && !named.length) f = searchIdx(E, all, q);
      rows = named;
      if (f && f.idx.length) { // 只用找到的每一筆重新加總
        const run = (dims) => E.pivot({ rows: dims, cols: p.col, measures: p.measures, rowsIdx: f.idx, na: pivotScope().na });
        // 找的是商品、分組裡卻沒有商品 → 自動多一欄「商品代號」（2026-12-15 使用者要求；只影響這次顯示，不改左邊的設定）
        const add = /exact|product/.test(f.kind) && !p.rows.some((k) => ['style', 'sku', 'sku2'].includes(k));
        try { res = run(add ? [...p.rows, 'sku'] : p.rows); } catch (err) { if (err.message !== 'TOO_BIG') throw err; res = run(p.rows); }
        lastPivot = res; rows = res.rows;
        $('#pvNote').textContent = searchNote(E, q, f.kind) + pivotNote();
      }
    }
    let usedCols = res.usedCols || [0];
    // 橫向欄位太多時，畫面只顯示金額最大的 40 欄（合計與匯出仍包含全部）
    const MAXC = 40; let colNote = '';
    if (usedCols.length > MAXC) {
      const top = new Set(usedCols.slice().sort((a, b) => Math.abs(res.colTotals[b][0] || 0) - Math.abs(res.colTotals[a][0] || 0)).slice(0, MAXC));
      colNote = ` · 橫向共 ${nf0.format(usedCols.length)} 欄，畫面只顯示「${MEASURES.find((x) => x.key === res.measures[0]).label}」最高的 ${MAXC} 欄，合計與匯出 CSV 包含全部`;
      usedCols = usedCols.filter((c) => top.has(c));
    }
    const ms = res.measures;
    const multiCol = !!res.colDim;
    // 排序
    if (S.pvSort) {
      const { key, dir } = S.pvSort;
      let g;
      if (key.startsWith('d:')) { const d = +key.slice(2); g = (r) => r.labels[d]; } else {
        const [c, m] = key.split(':').map(Number); g = c === -1 ? (r) => r.rowTotal[m] : (r) => (multiCol ? r.vals[c][m] : r.vals[0][m]);
      }
      rows = sortRows(rows, { key, dir }, g);
    }
    lastPivotRows = rows;
    $('#pvMeta').textContent = `${nf0.format(rows.length)} 組 · 從 ${nf0.format(res.matched)} 筆資料計算 · ${Math.round(res.ms)} 毫秒` + colNote;
    const sortCls = (key) => (S.pvSort && S.pvSort.key === key ? 'sorted' + (S.pvSort.dir > 0 ? ' asc' : '') : '');
    const label = (d, v) => (res.rowDims[d] === 'rep' ? repName(v) : v === '' ? '（空白）' : v);
    // 表頭
    let head;
    const dimTh = res.rowDims.map((k, d) => `<th ${multiCol ? 'rowspan="2"' : ''} data-k="d:${d}" class="${sortCls('d:' + d)}">${esc(dimLabel(k))}</th>`).join('') || `<th ${multiCol ? 'rowspan="2"' : ''}>總計</th>`;
    if (multiCol) {
      const colName = (c) => (res.colDim === 'rep' ? repName(res.colLabels[c]) : res.colLabels[c] || '（空白）');
      head = `<tr>${dimTh}${usedCols.map((c) => `<th class="grp" colspan="${ms.length}">${esc(colName(c))}</th>`).join('')}<th class="grp" colspan="${ms.length}">合計</th></tr>` +
        `<tr>${[...usedCols, -1].map((c) => ms.map((m, mi) => `<th class="n ${mi === 0 ? 'sep' : ''} ${sortCls(c + ':' + mi)}" data-k="${c}:${mi}">${esc(MEASURES.find((x) => x.key === m).label)}</th>`).join('')).join('')}</tr>`;
    } else {
      head = `<tr>${dimTh}${ms.map((m, mi) => `<th class="n ${sortCls('0:' + mi)}" data-k="0:${mi}">${esc(MEASURES.find((x) => x.key === m).label)}</th>`).join('')}</tr>`;
    }
    const cols = res.rowDims.map((k, d) => ({ key: 'd' + d, label: '', cls: d ? 'lbl dim2' : 'lbl', render: (r) => esc(label(d, r.labels[d])) }));
    if (!res.rowDims.length) cols.push({ key: 't', label: '', render: () => '全部' });
    const fms = ms.map((m) => fmtOf(m));
    if (multiCol) {
      for (const c of usedCols) ms.forEach((m, mi) => cols.push({ key: c + ':' + mi, n: 1, cls: mi === 0 ? 'sep' : '', render: (r) => fmt[fms[mi]](r.vals[c][mi]) }));
      ms.forEach((m, mi) => cols.push({ key: '-1:' + mi, n: 1, cls: mi === 0 ? 'sep' : '', render: (r) => `<strong>${fmt[fms[mi]](r.rowTotal[mi])}</strong>` }));
    } else ms.forEach((m, mi) => cols.push({ key: '0:' + mi, n: 1, render: (r) => fmt[fms[mi]](r.vals[0][mi]) }));
    // 總計列
    const nd = Math.max(1, res.rowDims.length);
    let foot = `<tr><td colspan="${nd}">總計</td>`;
    if (multiCol) { for (const c of usedCols) ms.forEach((m, mi) => { foot += `<td class="n ${mi === 0 ? 'sep' : ''}">${fmt[fms[mi]](res.colTotals[c][mi])}</td>`; }); ms.forEach((m, mi) => { foot += `<td class="n ${mi === 0 ? 'sep' : ''}">${fmt[fms[mi]](res.grand[mi])}</td>`; }); } else ms.forEach((m, mi) => { foot += `<td class="n">${fmt[fms[mi]](res.grand[mi])}</td>`; });
    foot += '</tr>';
    if (!res.rowDims.length) { rows = [{ labels: [], codes: [], vals: res.colTotals, rowTotal: res.grand }]; foot = ''; }
    table(box, cols, rows, {
      headHtml: head, foot, limit: Math.max(30, Math.min(300, Math.floor(12000 / Math.max(1, cols.length)))),
      empty: rows.length ? '' : pivotEmpty(q),
      onSort: (k) => { S.pvSort = toggleSort(S.pvSort, k); renderPivotResult(); },
      onRow: res.rowDims.length ? (r) => drillPivot(res, r) : null,
    });
    bindLoose();
  }
  // 點一列 → 若是客戶或商品就開明細
  function drillPivot(res, r) {
    const d0 = res.rowDims.indexOf('ck');
    if (d0 >= 0) { const c = S.E.customers({ dims: { ck: new Set([r.codes[d0]]) } }, refYm()).list[0]; if (c) return openCustomer(c); }
    for (const lv of ['sku', 'sku2']) {
      const di = res.rowDims.indexOf(lv);
      if (di >= 0) { const pp = S.E.products({ dims: { [lv]: new Set([r.codes[di]]) } }, refYm(), lv).list[0]; if (pp) return openProduct(pp, lv); }
    }
    // 其他：把這一列設為篩選，看明細
    res.rowDims.forEach((k, d) => { if (k !== 'ym' && k !== 'year' && k !== 'month' && k !== 'day') S.pivot.filters[k] = [r.codes[d]]; });
    if (res.rowDims.includes('ym')) { const y = pivotE().ymList[r.codes[res.rowDims.indexOf('ym')]]; S.pivot.from = y; S.pivot.to = y; }
    else if (res.rowDims.includes('year')) { const y = pivotE().yearList[r.codes[res.rowDims.indexOf('year')]], ms = pivotE().ymList.filter((v) => Math.floor(v / 100) === y && (!S.pivot.from || v >= S.pivot.from) && (!S.pivot.to || v <= S.pivot.to)); if (ms.length) { S.pivot.from = ms[0]; S.pivot.to = ms[ms.length - 1]; } }
    delete S.pivot.filters.day;
    S.pivot.mode = 'detail'; savePivot(); renderPivot();
    toast('已切換到詳細，並套用這一列當篩選');
  }

  const DETAIL_COLS = [
    { key: 'src', label: '來源' }, { key: 'ord', label: '單號' }, { key: 'ym', label: '年月', fmt: 'ym' },
    { key: 'date', label: '實際日期', fmtFn: (v) => (v ? `${Math.floor(v / 10000)}/${String(Math.floor(v / 100) % 100).padStart(2, '0')}/${String(v % 100).padStart(2, '0')}` : '') },
    { key: 'cust', label: '客戶代號' }, { key: 'cname', label: '客戶名' }, { key: 'region', label: '區域' }, { key: 'rep', label: '業務員' },
    { key: 'cat', label: '類別' }, { key: 'sku', label: '商品代號' }, { key: 'color', label: '顏色' },
    { key: 'qty', label: '數量', n: 1, fmt: 'qty' }, { key: 'unit', label: '單位' }, { key: 'sold', label: '賣出數', n: 1, fmt: 'qty' },
    { key: 'cost', label: '單價（成本）', n: 1, fmt: 'money2' }, { key: 'costFix', label: '補的成本', n: 1, render: (r) => (r.costFix == null ? '' : `<span class="est" title="${esc(r.costFixSrc)}">${fmt.money2(r.costFix)}</span><small class="muted cf-src">${esc(r.costFixSrc)}</small>`) },
    { key: 'price', label: '售價', n: 1, fmt: 'money2' },
    { key: 'amt', label: '金額', n: 1, fmt: 'money' }, { key: 'profit', label: '毛利', n: 1, fmt: 'money' },
    { key: 'margin', label: '毛利率', n: 1, fmt: 'pct' },
  ];
  // 明細的欄位：只看客戶 = 原本的；只看廠商、兩邊一起看時換成用得到的欄位
  const VEND_COL = { key: 'vend', label: '廠商' };
  function detailCols() {
    const { set } = pivotScope(), buy = set[2] || set[3], sale = set[0] || set[1];
    if (!buy) return DETAIL_COLS;
    if (sale) return DETAIL_COLS.flatMap((c) => (c.key === 'cname' ? [c, VEND_COL] : c.key === 'sold' ? [{ ...c, label: '件數' }] : [c]));
    const re = { date: '打單日期', sold: '件數', cost: '成本', amt: '品項總額' };
    return DETAIL_COLS.filter((c) => !['cust', 'cname', 'region', 'rep', 'costFix', 'price', 'profit', 'margin'].includes(c.key)).flatMap((c) => { const x = re[c.key] ? { ...c, label: re[c.key] } : c; return c.key === 'date' ? [x, VEND_COL] : [x]; });
  }
  function detailRow(i) {
    const ds = pivotE().ds; const o = { _i: i };
    for (const c of [...DETAIL_COLS, VEND_COL]) {
      const k = c.key;
      if (k === 'src') o.src = ds.srcNames ? ds.srcNames[ds.src[i]] : ds.src[i] ? '退貨' : '進貨';
      else if (ds.src[i] > 1 && ['price', 'profit', 'margin', 'costFix'].includes(k)) o[k] = null; // 廠商的單沒有售價、毛利
      else if (k === 'costFix') {
        const v = ds.num.costFix ? ds.num.costFix[i] : NaN; o.costFix = Number.isNaN(v) ? null : v;
        if (o.costFix != null) { const h = ds.num.costFixHow[i]; o.costFixSrc = `${ymLabel(ds.num.costFixYm[i])} ${h >= 2 ? '同款號' : '同商品代號'}${h % 2 ? '（另一個單位換算）' : ''}最常見的成本`; }
      }
      else if (k === 'margin') o.margin = ds.num.amt[i] ? ds.num.profit[i] / ds.num.amt[i] : null;
      else if (ds.str[k]) o[k] = ds.str[k].dict[ds.str[k].codes[i]];
      else if (c.fmtFn) o[k] = c.fmtFn(ds.num[k] ? ds.num[k][i] : 0);
      else if (ds.num[k]) o[k] = ds.num[k][i];
    }
    return o;
  }
  let detailIdx = null;
  function renderDetail() {
    const box = $('#pvTable');
    const t0 = performance.now();
    const XE = pivotE(), cols = detailCols();
    let idx = XE.select(pivotFilter());
    const q = pivotQ();
    if (q) { const f = searchIdx(XE, idx, q); idx = f.idx; if (idx.length) $('#pvNote').textContent = searchNote(XE, q, f.kind) + pivotNote(); }
    // 點表頭排序（2026-12-11 使用者要求：明細要能依單價等欄位排序）；排的是全部符合的明細，不只畫面上的
    const so = S.pivot.dsort;
    if (so && cols.some((c) => c.key === so.key)) {
      const ds = XE.ds, k = so.key, col = cols.find((c) => c.key === k);
      const key = k === 'src' ? (i) => ds.src[i] : k === 'margin' ? (i) => (ds.num.amt[i] && ds.src[i] < 2 ? ds.num.profit[i] / ds.num.amt[i] : null)
        : ds.str[k] ? (i) => ds.str[k].dict[ds.str[k].codes[i]] : ds.num[k] ? (i) => (Number.isNaN(ds.num[k][i]) ? null : ds.num[k][i]) : null;
      if (key) {
        const coll = new Intl.Collator('zh-Hant', { numeric: true });
        const kv = new Map(); for (const i of idx) kv.set(i, key(i));
        idx = Array.from(idx).sort((a, b) => {
          const x = kv.get(a), y = kv.get(b);
          if (x == null && y == null) return a - b; if (x == null) return 1; if (y == null) return -1;
          const d = col.n || typeof x === 'number' ? (x - y) : coll.compare(String(x ?? ''), String(y ?? ''));
          return d * so.dir || a - b;
        });
      }
    } else if (cols.includes(VEND_COL) && cols.some((c) => c.key === 'cname')) { // 客戶、廠商一起看：照日期從新到舊，兩邊才會穿插在一起
      const { date, ym } = XE.ds.num, kd = (i) => date[i] || ym[i] * 100;
      idx = Array.from(idx).sort((a, b) => kd(b) - kd(a) || a - b);
    }
    detailIdx = idx;
    const n = idx.length; const LIM = 500;
    const rows = []; for (let j = 0; j < Math.min(n, 5000); j++) rows.push(detailRow(idx[j]));
    $('#pvMeta').textContent = `${nf0.format(n)} 筆明細 · ${Math.round(performance.now() - t0)} 毫秒` + (n > 5000 ? '（畫面最多列出 5,000 筆，匯出可取得全部）' : '');
    table(box, cols, rows, { limit: LIM, onRow: (r) => openSlip(r._i), empty: n ? '' : pivotEmpty(q), sort: so, onSort: (k) => { S.pivot.dsort = toggleSort(S.pivot.dsort, k); savePivot(); renderDetail(); } });
    bindLoose();
    window.__detail = { n, first: rows.slice(0, 3).map((r) => ({ cost: r.cost, margin: r.margin })) }; // 測試用
  }

  // 原始單（2026-12-15 使用者要求：詳細要能看到原始單的樣子）：同一張單的每一個品項，照原本的順序、原本的數字（不進位、不補成本）
  function openSlip(i) {
    const ds = pivotE().ds, src = ds.src[i], buy = src > 1, code = ds.str.ord.codes[i];
    const rows = []; for (let j = 0; j < ds.n; j++) if (ds.src[j] === src && ds.str.ord.codes[j] === code) rows.push(j);
    const t = (k, j = i) => ds.str[k].dict[ds.str[k].codes[j]], v = (k, j) => ds.num[k][j], q = (x) => (x == null || Number.isNaN(x) ? '—' : esc(new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 6 }).format(x))); // 照原本的小數
    const uniq = (k) => [...new Set(rows.map((j) => t(k, j)).filter(Boolean))].join('、') || '—';
    const kind = ['出貨單', '退貨單', '進貨單', '退回廠商單'][src];
    const sum = (k) => rows.reduce((s, j) => s + v(k, j), 0), amt = sum('amt');
    const c = buy ? S.BE.c : null, tot = buy ? (rows.map((j) => c.tot[j - ds.n0]).find((x) => x) || 0) : 0;
    const dates = [...new Set(rows.map((j) => v('date', j)).filter(Boolean))];
    const info = [['單號', esc(t('ord'))], [buy ? '打單日期' : src ? '退貨日期' : '出貨日期', dates.length ? esc(dates.map(dayLabel).join('、')) : `<span class="muted">沒有日期（${esc(ymLabel(v('ym', i)))}）</span>`],
      ...(buy ? [['廠商', esc(uniq('vend'))]] : [['客戶', esc(`${t('cust')} ${t('cname')}`)], ['業務員', esc(uniq('rep'))]])];
    const head = ['序', '類別', '商品代號', '顏色', '數量', '單位', ...(buy ? ['成本'] : ['單價（成本）', '售價']), buy ? '品項總額' : '金額'];
    const nCol = head.length;
    openDrawer(`${kind} ${t('ord')}`, buy ? uniq('vend') : `${t('cust')} ${t('cname')}`,
      `<div class="slip${buy ? ' buy' : ''}"><div class="slip-h"><b>${kind}</b><dl>${info.map(([k, x]) => `<div><dt>${k}</dt><dd>${x}</dd></div>`).join('')}</dl></div>
        <div class="slip-w"><table><thead><tr>${head.map((h, k) => `<th class="${k === 4 || k > 5 ? 'n' : ''}">${h}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((j, k) => `<tr><td>${esc(buy ? c.ln[j - ds.n0] || k + 1 : k + 1)}</td><td>${esc(t('cat', j))}</td><td>${esc(t('sku', j))}</td><td>${esc(t('color', j))}</td><td class="n">${q(v('qty', j))}</td><td>${esc(t('unit', j))}</td><td class="n">${q(v('cost', j))}</td>${buy ? '' : `<td class="n">${q(v('price', j))}</td>`}<td class="n">${q(v('amt', j))}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td colspan="${nCol - 1}">合計　${nf0.format(rows.length)} 個品項、${q(sum('sold'))} 件</td><td class="n">${q(amt)}</td></tr></tfoot></table></div>
        ${tot && Math.abs(tot - amt) >= 1 ? `<p class="slip-w2">單上的進貨總額是 ${q(tot)}，和品項加起來不一樣。</p>` : ''}</div>
      <p class="hint">照匯入的原始資料列出，數字沒有進位。</p>`);
    window.__slip = { src, ord: t('ord'), n: rows.length, amt, pcs: sum('sold') }; // 測試用
  }

  function exportPivot() {
    const p = S.pivot;
    if (p.mode === 'detail') {
      const idx = detailIdx || pivotE().select(pivotFilter()), cols = detailCols();
      const rows = []; for (let j = 0; j < idx.length; j++) { const r = detailRow(idx[j]); rows.push(cols.map((c) => (c.key === 'ym' ? ymLabel(r.ym) : r[c.key]))); }
      return downloadCsv('明細', cols.map((c) => c.label), rows);
    }
    const res = lastPivot; if (!res) return;
    const ms = res.measures.map((m) => MEASURES.find((x) => x.key === m).label);
    const header = res.rowDims.map(dimLabel);
    const cols = res.usedCols || [0];
    if (res.colDim) { for (const c of cols) ms.forEach((m) => header.push(res.colLabels[c] + ' ' + m)); ms.forEach((m) => header.push('合計 ' + m)); } else header.push(...ms);
    const rows = (lastPivotRows || res.rows).map((r) => {
      const a = r.labels.slice();
      if (res.colDim) { for (const c of cols) a.push(...r.vals[c]); a.push(...r.rowTotal); } else a.push(...r.vals[0]);
      return a;
    });
    downloadCsv('樞紐分析', header, rows);
  }

  // =====================================================
  // 客戶
  // =====================================================
  const CUST_FILTER_DIMS = ['region', 'rep', 'big', 'cat', 'sku2', 'year'];
  function idleMatch(v, rule) {
    if (rule === 'all') return true;
    const [a, b] = rule.split('-'); return v >= +a && (b === '' || v <= +b);
  }
  // 期間（共用 S.span）：每位客戶在這段期間、去年同期的淨銷售，接到列表的每一列上
  function custData() {
    const E = S.E, ref = refYm();
    const R = Period.range(E, ref, S.span);
    const f = { dims: toDims(S.cust.filters) };
    const res = E.customers(f, ref);
    const by = (pf) => new Map(E.pivot({ rows: ['ck'], cols: null, measures: ['net', 'orders', 'netProfit'], filter: { ...pf, ...f } }).rows.map((r) => [r.codes[0], r.vals[0]]));
    const cm = by(R.f), pm = R.pf ? by(R.pf) : null;
    const q = S.cust.q.toLowerCase();
    let list = res.list.filter((c) => idleMatch(c.idle, S.cust.idle) && (!q || c.key.toLowerCase().includes(q))).map((c) => {
      const v = cm.get(c.ck), pv = pm ? pm.get(c.ck) : null;
      return { ...c, pNet: v ? v[0] : 0, pOrders: v ? v[1] : 0, pPrev: pv ? pv[0] : 0, pG: pv && pv[0] ? ((v ? v[0] : 0) - pv[0]) / Math.abs(pv[0]) : null };
    });
    list = sortRows(list, S.cust.sort);
    return { list, res, R };
  }
  const growthCell = (r) => (r.pPrev ? `<span class="${r.pG >= 0 ? 'up' : 'down'}">${r.pG >= 0 ? '▲' : '▼'} ${fmt.pct(Math.abs(r.pG))}</span>` : r.pNet ? '<span class="muted">新</span>' : '<span class="muted">—</span>');
  const CUST_COLS = [
    { key: 'code', label: '客戶代號' }, { key: 'name', label: '客戶名', cls: 'lbl' }, { key: 'region', label: '區域' },
    { key: 'rep', label: '業務員', render: (r) => esc(repName(r.rep)) },
    { key: 'pNet', label: '期間淨銷售', n: 1, fmt: 'money', cls: 'per' }, { key: 'pPrev', label: '去年同期', n: 1, fmt: 'money', cls: 'per', prev: 1 }, { key: 'pG', label: '成長', n: 1, render: growthCell, cls: 'per', prev: 1 },
    { key: 'first', label: '第一筆交易', fmt: 'ym' }, { key: 'last', label: '最近交易', fmt: 'ym' },
    { key: 'tenure', label: '交易至今(月)', n: 1, fmt: 'int' },
    { key: 'idle', label: '靜止(月)', n: 1, render: (r) => monthsCell(r.idle, 'idle', 24) },
    { key: 'freq', label: '購買頻率(天)', n: 1, render: (r) => (r.freq == null ? '<span class="muted">只買過 1 天</span>' : nf1.format(r.freq)) },
    { key: 'buyDays', label: '購買天數', n: 1, render: (r) => (r.freqBy === 'date' ? nf0.format(r.buyDays) : '—') },
    { key: 'orders', label: '訂單數', n: 1, fmt: 'int' },
    { key: 'sales', label: '銷貨金額(全部)', n: 1, fmt: 'money' }, { key: 'returns', label: '退貨金額(全部)', n: 1, fmt: 'money' },
    { key: 'margin', label: '總毛利率', n: 1, fmt: 'pct' },
  ];
  // 列表被搜尋、活躍狀態縮小時，圖也只算這些客戶（和列表連動）
  function narrowDims(base, key, codes, narrowed) { const d = { ...base }; if (narrowed) d[key] = new Set(codes); return d; }
  function renderCustomers() {
    const { list, res, R } = custData();
    $('#cuSub').textContent = `期間 ${R.label}${R.pf ? `（對照去年同期 ${R.prevLabel}）` : ''}：圖和列表的「期間淨銷售」都跟著上面的期間、篩選和搜尋變。靜止月數以 ${ymLabel(res.ref)} 為基準月。` + (S.E.maxDate
      ? '購買頻率 = 平均每隔幾天買一次：用實際出貨日期，第一次到最近一次相隔的天數 ÷（購買天數 − 1），同一天的好幾張單只算一次。'
      : '購買頻率 = 第一筆到最近一筆的月數 ÷ 訂單數 × 30（這份資料沒有實際出貨日期；匯入系統原始資料後會改用實際日期，比較準）。');
    $$('#cuIdle button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.cust.idle));
    renderFilterChips($('#cuFilters'), $('#cuAddFilter'), S.cust.filters, CUST_FILTER_DIMS, renderCustomers, (k) => { const d = toDims(S.cust.filters); delete d[k]; return { src: 'sales', dims: d }; });
    Period.mount($('#cuPeriod'), S.span, S.E, refYm(), () => { store.set('span', S.span); renderCustomers(); }, esc);
    renderCustCharts(list, R);
    table($('#cuTable'), CUST_COLS.filter((c) => !c.prev || R.pf), list, {
      sort: S.cust.sort, onSort: (k) => { S.cust.sort = toggleSort(S.cust.sort, k); renderCustomers(); },
      onRow: openCustomer, limit: 300, empty: '沒有符合條件的客戶',
    });
  }
  function renderCustCharts(list, R) {
    const E = S.E, has = !!R.pf;
    const narrowed = !!S.cust.q || S.cust.idle !== 'all';
    const dims = narrowDims(toDims(S.cust.filters), 'ck', list.map((c) => c.ck), narrowed);
    const tr = Period.trend(E, R, dims, 'net');
    // 客戶組成（人數）：這段期間第一次買的新客戶、回頭的老客戶、去年同期有買但這段期間沒買
    const buyers = list.filter((c) => c.pNet || c.pOrders);
    const isNew = (c) => c.first >= R.F[0] && c.first <= R.F[1];
    const nNew = buyers.filter(isNew).length, nOld = buyers.length - nNew, nLost = has ? list.filter((c) => !c.pOrders && c.pPrev > 0).length : 0;
    const top = list.filter((c) => c.pNet > 0).sort((a, b) => b.pNet - a.pNet).slice(0, 15);
    const totNet = tr.cur.reduce((t, v) => t + v, 0), totPrev = has ? tr.prev.reduce((t, v) => t + v, 0) : 0;
    $('#cuCharts').innerHTML = `<div class="panel"><div class="panel-head"><h2>這段期間的淨銷售 <span class="linked">跟著期間・篩選</span></h2></div>
        <p class="hint">${narrowed || Object.keys(S.cust.filters).length ? `只算列表裡的 ${nf0.format(list.length)} 位客戶。` : '全部客戶。'}${esc(tr.hint)} 合計 <b>${fmt.big(totNet)}</b>${has ? `，去年同期 ${fmt.big(totPrev)}（${totPrev ? (totNet >= totPrev ? '▲' : '▼') + ' ' + fmt.pct(Math.abs(totNet - totPrev) / Math.abs(totPrev)) : '—'}）` : ''}。</p><div class="chart" id="cuTrend"></div></div>
      <div class="grid2"><div class="panel"><div class="panel-head"><h2>前 15 大客戶 <span class="linked">跟著期間・篩選</span></h2></div><p class="hint">長條是這段期間的淨銷售${has ? '，細線是去年同期' : ''}。點一列看客戶明細。</p><div id="cuTop"></div></div>
        <div class="panel"><div class="panel-head"><h2>客戶組成 <span class="linked">跟著期間・篩選</span></h2></div><p class="hint">左邊是人數：這段期間有買的客戶裡，第一次跟我們買的是新客戶${has ? '；「沒再買」是去年同期有買、這段期間沒買' : ''}，點一塊把列表排成那一群在最上面。右邊是各區域的淨銷售，點一塊就只看那個區域。</p>
          <div class="donuts"><div><h3>新客戶／老客戶（人數）</h3><div id="cuMix"></div></div><div><h3>區域（淨銷售）</h3><div id="cuRegion"></div></div></div></div></div>`;
    Charts.render($('#cuTrend'), { type: has ? 'combo' : 'bar', labels: tr.labels, series: [{ name: list.length === 1 ? list[0].name : '合計淨銷售', kind: 'bar', cls: list.length === 1 ? custColor(list[0].ck) : 'total', values: tr.cur }, ...(has ? [{ name: '去年同期', kind: 'line', dash: true, cls: 's3', values: tr.prev }] : [])], fmt: fmt.money, axisFmt: fmt.axis, title: '這段期間的淨銷售' });
    Charts.hbars($('#cuTop'), { rows: top.map((c) => ({ label: c.code + ' ' + c.name, value: c.pNet, prev: has ? c.pPrev : null, cls: custColor(c.ck), c, note: has ? growthCell(c) : '' })), fmt: fmt.big, limit: 15, onClick: (x) => openCustomer(x.c) });
    Charts.donut($('#cuMix'), { items: [{ label: '老客戶', value: nOld, cls: 'c1', k: 'old' }, { label: '新客戶', value: nNew, cls: 'c3', k: 'new' }, ...(has ? [{ label: '沒再買', value: nLost, cls: 'c8', k: 'lost' }] : [])].filter((x) => x.value > 0),
      fmt: (v) => nf0.format(v) + ' 位', title: '客戶組成', sort: false, center: { value: nf0.format(buyers.length), label: '有買的客戶' },
      onClick: (d) => { S.cust.sort = d.k === 'lost' ? { key: 'pPrev', dir: -1 } : d.k === 'new' ? { key: 'first', dir: -1 } : { key: 'pNet', dir: -1 }; renderCustomers(); $('#cuTable').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
    const regRows = E.pivot({ rows: ['region'], cols: null, measures: ['net'], filter: { ...R.f, dims } }).rows.map((r) => ({ label: r.labels[0], value: r.vals[0][0], cls: colorOf('region', r.labels[0]) })).filter((x) => x.value > 0);
    Charts.donut($('#cuRegion'), { items: regRows, fmt: fmt.big, title: '區域', center: { value: fmt.big(regRows.reduce((t, x) => t + x.value, 0)), label: '淨銷售' },
      onClick: (d) => { const code = E.dim('region').labels.indexOf(d.label); if (code < 0) return; S.cust.filters = { ...S.cust.filters, region: [code] }; renderCustomers(); } });
    window.__cust = { region: regRows.length, trend: tr, nNew, nOld, nLost, top: top.map((c) => [c.name, c.pNet, c.pPrev]), period: R.label }; // 測試用
  }
  function bindCustomers() {
    let t; $('#cuSearch').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { S.cust.q = e.target.value.trim(); renderCustomers(); }, 150); });
    $('#cuIdle').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.cust.idle = b.dataset.v; renderCustomers(); });
    $('#cuExport').addEventListener('click', () => {
      const { list, R } = custData();
      const cc = CUST_COLS.filter((c) => !c.prev || R.pf);
      downloadCsv('客戶交易', cc.map((c) => c.label), list.map((r) => cc.map((c) => {
        const v = r[c.key]; if (c.fmt === 'ym') return ymLabel(v); if (c.key === 'pG') return v == null ? '' : Math.round(v * 10000) / 100 + '%'; if (c.key === 'freq') return v == null ? '' : Math.round(v * 100) / 100; if (c.key === 'buyDays') return r.freqBy === 'date' ? v : ''; if (c.key === 'margin') return v == null ? '' : Math.round(v * 10000) / 100 + '%'; if (c.key === 'rep') return repName(v); return v;
      })));
    });
  }

  // =====================================================
  // 商品
  // =====================================================
  const PROD_FILTER_DIMS = ['big', 'cat', 'size', 'color', 'region', 'rep', 'ck', 'year'];
  function prodData() {
    const E = S.E, ref = refYm(), lv = S.prod.level;
    const R = Period.range(E, ref, S.span);
    const fdims = toDims(S.prod.filters);
    const res = E.products({ dims: fdims }, ref, lv);
    const by = (pf) => new Map(E.pivot({ rows: [lv], cols: null, measures: ['net', 'soldQty'], filter: { ...pf, dims: fdims } }).rows.map((r) => [r.labels[0], r.vals[0]]));
    const cm = by(R.f), pm = R.pf ? by(R.pf) : null;
    const q = S.prod.q.toLowerCase();
    let list = res.list.filter((p) => idleMatch(p.idle, S.prod.idle) && (!q || p.code.toLowerCase().includes(q) || (p.sku2 || '').toLowerCase().includes(q) || (p.style || '').toLowerCase().includes(q))).map((p) => {
      const v = cm.get(p.code), pv = pm ? pm.get(p.code) : null;
      return { ...p, pNet: v ? v[0] : 0, pQty: v ? v[1] : 0, pPrev: pv ? pv[0] : 0, pPrevQty: pv ? pv[1] : 0, pG: pv && pv[0] ? ((v ? v[0] : 0) - pv[0]) / Math.abs(pv[0]) : null };
    });
    list = sortRows(list, S.prod.sort, S.prod.sort.key === 'retRate' ? (r) => (r.sales ? r.returns / r.sales : null) : null);
    return { list, res, R };
  }
  const LEVEL_NAME = { sku: '商品代號', sku2: '簡化代碼', style: '款號' };
  function prodCols(hasPrev) {
    const lv = S.prod.level;
    const c = [{ key: 'code', label: LEVEL_NAME[lv], cls: 'lbl' }];
    if (lv === 'sku') c.push({ key: 'sku2', label: '簡化代碼', cls: 'dim2' });
    if (lv !== 'style') c.push({ key: 'style', label: '款號', cls: 'dim2' });
    c.push(
      { key: 'big', label: '大類' },
      { key: 'cat', label: '類別' },
      { key: 'pQty', label: '期間賣出數', n: 1, fmt: 'qty', cls: 'per' }, { key: 'pNet', label: '期間淨銷售', n: 1, fmt: 'money', cls: 'per' },
      ...(hasPrev ? [{ key: 'pPrev', label: '去年同期', n: 1, fmt: 'money', cls: 'per' }, { key: 'pG', label: '成長', n: 1, render: growthCell, cls: 'per' }] : []),
      { key: 'first', label: '第一筆售出', fmt: 'ym' }, { key: 'last', label: '最近售出', fmt: 'ym' },
      { key: 'tenure', label: '已賣(月)', n: 1, fmt: 'int' },
      { key: 'idle', label: '滯銷/停售(月)', n: 1, render: (r) => monthsCell(r.idle, 'idle', 24) },
      { key: 'qty', label: '賣出數(全部)', n: 1, fmt: 'qty' }, { key: 'recentQty', label: '近 12 月賣出', n: 1, fmt: 'qty' },
      { key: 'sales', label: '銷貨金額(全部)', n: 1, fmt: 'money' }, { key: 'returns', label: '退貨金額(全部)', n: 1, fmt: 'money' },
      { key: 'retRate', label: '退貨率', n: 1, render: (r) => fmt.pct(r.sales ? r.returns / r.sales : null) },
      { key: 'custs', label: '客戶數', n: 1, fmt: 'int' },
    );
    return c;
  }
  function renderProducts() {
    const { list, res, R } = prodData();
    $('#prSub').textContent = `期間 ${R.label}${R.pf ? `（對照去年同期 ${R.prevLabel}）` : ''}：圖和列表的「期間」欄都跟著上面的期間、篩選和搜尋變。滯銷月數以 ${ymLabel(res.ref)} 為基準月 = 基準月 − 最近一次售出的年月。`;
    $$('#prIdle button').forEach((b) => b.classList.toggle('on', b.dataset.v === S.prod.idle));
    renderFilterChips($('#prFilters'), $('#prAddFilter'), S.prod.filters, PROD_FILTER_DIMS, renderProducts, (k) => { const d = toDims(S.prod.filters); delete d[k]; return { src: 'sales', dims: d }; });
    Period.mount($('#prPeriod'), S.span, S.E, refYm(), () => { store.set('span', S.span); renderProducts(); }, esc);
    renderProdCharts(list, R);
    table($('#prTable'), prodCols(!!R.pf), list, {
      sort: S.prod.sort, onSort: (k) => { S.prod.sort = toggleSort(S.prod.sort, k); renderProducts(); },
      onRow: (r) => openProduct(r, S.prod.level), limit: 300, empty: '沒有符合條件的商品',
    });
  }
  // 類別圓餅的顏色看它屬於哪個大類（使用者指定）：女 = 紅橘黃、男 = 藍靛紫、童 = 綠色系、配件／百貨／其他 = 棕灰色系；
  // 同一個大類裡依金額大小輪流用不同深淺，相鄰兩塊一定分得出來
  const CAT_TONES = { w: ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'], m: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8'], k: ['k1', 'k2', 'k3', 'k4'], a: ['a1', 'a2', 'a3', 'a4', 'a5'] };
  const toneOf = (big) => (/女/.test(big) ? 'w' : /男/.test(big) ? 'm' : /童/.test(big) ? 'k' : 'a');
  function catItems(E, m, filter) {
    const by = new Map();
    E.pivot({ rows: ['cat', 'big'], cols: null, measures: [m], filter }).rows.forEach((r) => {
      const k = r.labels[0] || '（空白）', o = by.get(k) || { label: k, value: 0, big: r.labels[1] || '', bigV: -1 };
      o.value += r.vals[0][0]; if (r.vals[0][0] > o.bigV) { o.big = r.labels[1] || ''; o.bigV = r.vals[0][0]; }
      by.set(k, o);
    });
    // 2026-11-27 使用者要求：不再用男女童分色，改成每個類別代碼一個固定的顏色（照代碼順序配色，每張圖同一個類別同一個顏色）
    return [...by.values()].filter((x) => x.value > 0).sort((a, b) => b.value - a.value).map((x) => ({ label: x.label, value: x.value, cls: colorOf('cat', x.label) }));
  }
  function renderProdCharts(list, R) {
    const E = S.E, has = !!R.pf, lv = S.prod.level;
    const narrowed = !!S.prod.q || S.prod.idle !== 'all';
    let dims = toDims(S.prod.filters);
    if (narrowed) { const idx = new Map(E.ds.str[lv].dict.map((v, i) => [v, i])); dims = narrowDims(dims, lv, list.map((p) => idx.get(p.code)), true); }
    const m = S.prod.metric === 'qty' ? 'soldQty' : 'net';
    const vf = m === 'soldQty' ? (v) => nf0.format(v) + ' 件' : fmt.big;
    const tr = Period.trend(E, R, dims, m);
    const key = m === 'soldQty' ? 'pQty' : 'pNet', pkey = m === 'soldQty' ? 'pPrevQty' : 'pPrev';
    const top = list.filter((p) => p[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 15);
    const mix = (dim) => E.pivot({ rows: [dim], cols: null, measures: [m], filter: { ...R.f, dims } }).rows.map((r) => ({ label: r.labels[0] || '（空白）', value: r.vals[0][0], cls: colorOf(dim, r.labels[0]) })).filter((x) => x.value > 0);
    const tot = tr.cur.reduce((t, v) => t + v, 0), totP = has ? tr.prev.reduce((t, v) => t + v, 0) : 0;
    const what = m === 'soldQty' ? '賣出數' : '淨銷售';
    $('#prCharts').innerHTML = `<div class="panel"><div class="panel-head"><h2>這段期間的${what} <span class="linked">跟著期間・篩選</span></h2><div class="seg" id="prMetric"><button data-v="net" class="${m === 'net' ? 'on' : ''}">淨銷售（元）</button><button data-v="qty" class="${m === 'soldQty' ? 'on' : ''}">賣出數（件）</button></div></div>
        <p class="hint">${narrowed || Object.keys(S.prod.filters).length ? `只算列表裡的 ${nf0.format(list.length)} 個${LEVEL_NAME[lv]}。` : `全部${LEVEL_NAME[lv]}。`}${esc(tr.hint)} 合計 <b>${vf(tot)}</b>${has ? `，去年同期 ${vf(totP)}（${totP ? (tot >= totP ? '▲' : '▼') + ' ' + fmt.pct(Math.abs(tot - totP) / Math.abs(totP)) : '—'}）` : ''}。</p><div class="chart" id="prTrend"></div></div>
      <div class="grid2"><div class="panel"><div class="panel-head"><h2>${what}前 15 名（${LEVEL_NAME[lv]}） <span class="linked">跟著期間・篩選</span></h2></div><p class="hint">長條是這段期間${has ? '，細線是去年同期' : ''}。點一列看商品明細（尺寸、顏色、誰在買）。</p><div id="prTop"></div></div>
        <div class="panel"><div class="panel-head"><h2>${what}從哪裡來 <span class="linked">跟著期間・篩選</span></h2></div><div class="donuts"><div><h3>商品大類</h3><div id="prBig"></div></div><div><h3>類別</h3><div id="prCat"></div></div></div><p class="hint">點圓餅的一塊，就加上那一塊的篩選。</p></div></div>`;
    $('#prMetric').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; S.prod.metric = b.dataset.v; renderProducts(); };
    Charts.render($('#prTrend'), { type: has ? 'combo' : 'bar', labels: tr.labels, series: [{ name: list.length === 1 ? list[0].code : '合計' + what, kind: 'bar', cls: list.length === 1 ? colorOf('big', list[0].big) : 'total', values: tr.cur }, ...(has ? [{ name: '去年同期', kind: 'line', dash: true, cls: 's3', values: tr.prev }] : [])], fmt: m === 'soldQty' ? fmt.int : fmt.money, axisFmt: fmt.axis, title: '這段期間的' + what });
    Charts.hbars($('#prTop'), { rows: top.map((p) => ({ label: p.code, value: p[key], prev: has ? p[pkey] : null, cls: colorOf('big', p.big), p, note: has ? growthCell(p) : '' })), fmt: vf, limit: 15, onClick: (x) => openProduct(x.p, lv) });
    const addFilter = (dim) => (d) => { const code = E.dim(dim).labels.indexOf(d.label === '（空白）' ? '' : d.label); if (code < 0) return; S.prod.filters = { ...S.prod.filters, [dim]: [code] }; renderProducts(); };
    Charts.donut($('#prBig'), { items: mix('big'), fmt: vf, title: '商品大類', onClick: addFilter('big') });
    Charts.donut($('#prCat'), { items: catItems(E, m, { ...R.f, dims }), fmt: vf, title: '類別', onClick: addFilter('cat') });
    window.__prod = { trend: tr, top: top.map((p) => [p.code, p[key], p[pkey]]), period: R.label }; // 測試用
  }
  function bindProducts() {
    let t; $('#prSearch').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { S.prod.q = e.target.value.trim(); renderProducts(); }, 150); });
    $('#prIdle').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.prod.idle = b.dataset.v; renderProducts(); });
    $('#prExport').addEventListener('click', () => {
      const { list, R } = prodData(); const cols = prodCols(!!R.pf);
      downloadCsv('商品銷售', cols.map((c) => c.label), list.map((r) => cols.map((c) => {
        if (c.fmt === 'ym') return ymLabel(r[c.key]); if (c.key === 'pG') return r.pG == null ? '' : Math.round(r.pG * 10000) / 100 + '%'; if (c.key === 'retRate') return r.sales ? Math.round(r.returns / r.sales * 10000) / 100 + '%' : ''; return r[c.key];
      })));
    });
  }

  // =====================================================
  // 明細抽屜
  // =====================================================
  function openDrawer(title, sub, html) {
    $('#drawerTitle').textContent = title; $('#drawerSub').textContent = sub;
    $('#drawerContent').innerHTML = html;
    const d = $('#drawer'); d.classList.add('open'); d.setAttribute('aria-hidden', 'false');
    $('.drawer-body').scrollTop = 0;
  }
  function closeDrawer() { const d = $('#drawer'); d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); }
  $('#drawer').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeDrawer(); });

  function monthlySeries(dims, n = 24) {
    const E = S.E; const ref = refYm();
    const p = E.pivot({ rows: ['ym'], cols: null, measures: ['sales', 'returns', 'soldQty'], filter: { dims } });
    const map = new Map(p.rows.map((r) => [E.ymList[r.codes[0]], r.vals[0]]));
    const labels = [], s = [], r = [], q = [];
    let y = Math.floor(ref / 100), m = ref % 100;
    const arr = [];
    for (let i = 0; i < n; i++) { arr.unshift(y * 100 + m); m--; if (m === 0) { m = 12; y--; } }
    for (const ym of arr) { const v = map.get(ym); labels.push(ymLabel(ym)); s.push(v ? v[0] : 0); r.push(v ? v[1] : 0); q.push(v ? v[2] : 0); }
    return { labels, s, r, q };
  }
  // 明細視窗裡跟著期間（S.span）的走勢圖
  function drawerTrend(dims, m, name, cls) {
    const R = Period.range(S.E, refYm(), S.span), tr = Period.trend(S.E, R, dims, m), has = !!R.pf;
    $('#dwTrendHint').textContent = tr.hint + '（期間在業務、客戶、商品頁上面選）';
    Charts.render($('#dwTrend'), { type: has ? 'combo' : 'bar', labels: tr.labels, series: [{ name, kind: 'bar', cls, values: tr.cur }, ...(has ? [{ name: '去年同期', kind: 'line', dash: true, cls: 's3', values: tr.prev }] : [])], fmt: m === 'soldQty' ? fmt.int : fmt.money, axisFmt: fmt.axis, title: name });
  }
  function kpiHtml(items) { return `<div class="kpis">${items.map((x) => `<div class="kpi"><div class="k">${x.k}</div><div class="v">${x.v}</div>${x.d ? `<span class="d">${x.d}</span>` : ''}</div>`).join('')}</div>`; }

  function openCustomer(c) {
    const dims = { ck: new Set([c.ck]) };
    const html = kpiHtml([
      { k: '最近交易', v: c.lastDate ? dayLabel(c.lastDate) : ymLabel(c.last), d: c.lastDate && S.E.maxDate ? `距最新資料 ${nf0.format(dayNum(S.E.refDate(refYm())) - dayNum(c.lastDate))} 天・靜止 ${c.idle} 個月` : `靜止 ${c.idle} 個月` },
      { k: '第一筆交易', v: c.firstDate ? dayLabel(c.firstDate) : ymLabel(c.first), d: `交易至今 ${c.tenure} 個月` },
      { k: '購買頻率', v: c.freq == null ? '只買過 1 天' : '每 ' + nf1.format(c.freq) + ' 天', d: c.freqBy === 'date' ? `${c.buyDays} 天有買、${c.orders} 張訂單（依實際日期）` : `${c.orders} 張訂單、${c.activeMonths} 個月有交易（依單號）` },
      { k: '銷貨金額', v: fmt.big(c.sales), d: `總毛利率 ${fmt.pct(c.margin)}` },
      { k: '退貨金額', v: fmt.big(c.returns), d: `退貨率 ${fmt.pct(c.sales ? c.returns / c.sales : null)}` },
      { k: '淨銷售', v: fmt.big(c.net), d: `${c.region}・${repName(c.rep)}` },
      ...(() => { const cr = creditOf(c.code); return cr ? [{ k: '信用額度', v: fmt.big(cr.limit), d: `目前欠 ${fmt.money(cr.owe)}${cr.est ? '（估）' : ''}・${cr.over || cr.estOver ? '<span class="bad">超過額度</span>' : '還可以用 ' + fmt.money(cr.left)}` }] : []; })(),
    ]) + `<div class="panel"><div class="panel-head"><h2>這段期間 <span class="linked">${esc(Period.range(S.E, refYm(), S.span).label)}</span></h2></div><p class="hint" id="dwTrendHint"></p><div class="chart" id="dwTrend"></div></div>
      <div class="panel"><div class="panel-head"><h2>近 24 個月</h2></div><div class="chart" id="dwChart"></div></div>
      <div class="panel"><div class="panel-head"><h2>買哪些商品大類</h2></div><div id="dwBig"></div></div>
      <div class="panel"><div class="panel-head"><h2>買最多的款號</h2><button class="btn" id="dwPivot">在樞紐分析中查看</button></div><div id="dwTop"></div></div>`;
    openDrawer(c.name || c.code, `${c.code}・${c.region}`, html);
    drawerTrend(dims, 'net', '淨銷售', 'c1');
    const ms = monthlySeries(dims);
    Charts.render($('#dwChart'), { type: 'bar', labels: ms.labels, series: [{ name: '銷貨', values: ms.s, cls: 'c1' }, { name: '退貨', values: ms.r, cls: 'c2' }], fmt: fmt.money, axisFmt: fmt.axis });
    Charts.donut($('#dwBig'), { items: S.E.pivot({ rows: ['big'], cols: null, measures: ['net'], filter: { dims } }).rows.map((r) => ({ label: r.labels[0], value: r.vals[0][0], cls: colorOf('big', r.labels[0]) })), fmt: fmt.big, title: '商品大類' });
    const p = S.E.pivot({ rows: ['style'], cols: null, measures: ['soldQty', 'sales', 'returns'], filter: { dims } });
    const prodIdx = new Map(S.E.products({ dims }, refYm(), 'style').list.map((x) => [x.code, x]));
    const rows = p.rows.map((r) => ({ code: r.labels[0], qty: r.vals[0][0], sales: r.vals[0][1], ret: r.vals[0][2], last: (prodIdx.get(r.labels[0]) || {}).last })).sort((a, b) => b.sales - a.sales);
    table($('#dwTop'), [
      { key: 'code', label: '款號' }, { key: 'last', label: '最近購買', fmt: 'ym' },
      { key: 'qty', label: '賣出數', n: 1, fmt: 'qty' }, { key: 'sales', label: '銷貨金額', n: 1, fmt: 'money' }, { key: 'ret', label: '退貨金額', n: 1, fmt: 'money' },
    ], rows, { limit: 30, onRow: (r) => { const pp = S.E.products({}, refYm(), 'style').list.find((x) => x.code === r.code); if (pp) openProduct(pp, 'style', { ck: c.ck }); } });
    $('#dwPivot').onclick = () => { closeDrawer(); S.pivot = { ...S.pivot, mode: 'agg', rows: ['style'], col: 'year', measures: ['soldQty', 'net'], filters: { ck: [c.ck] } }; savePivot(); go('pivot'); };
  }

  // 哪個尺寸、哪個顏色賣最好：依賣出數排名，再列出尺寸 × 顏色的賣出數
  function renderSizeColor(box, dims, extra = {}) {
    const E = S.E;
    const by = (dim) => E.pivot({ rows: [dim], cols: null, measures: ['soldQty', 'sales', 'retRate'], filter: { ...extra, dims } }).rows
      .map((r) => ({ code: r.codes[0], label: r.labels[0], qty: r.vals[0][0], sales: r.vals[0][1], rr: r.vals[0][2] })).filter((r) => r.sales || r.qty);
    const useAmt = (rows) => rows.every((r) => !r.qty); // 單位不是件／打時賣出數會是 0，改用金額
    const sizes = by('size'), colors = by('color');
    const key = useAmt(sizes) ? 'sales' : 'qty';
    const vfmt = key === 'qty' ? (v) => nfq.format(v) + ' 件' : (v) => fmt.money(v) + ' 元';
    const tot = sizes.reduce((s, r) => s + r[key], 0) || 1;
    const top = (rows) => rows.slice().sort((a, b) => b[key] - a[key]);
    const ss = top(sizes), cs = top(colors);
    const list = (rows) => rows.slice(0, 10).map((r, i) => `<div class="srow"><div class="sl"><span>${i === 0 ? '🏆 ' : ''}${esc(r.label || '（空白）')}</span><b>${vfmt(r[key])}・${fmt.pct(r[key] / tot)}</b></div><div class="sb"><i class="b1" style="width:${Math.max(1, r[key] / (rows[0][key] || 1) * 100)}%"></i></div>${r.rr ? `<small class="muted">退貨率 ${fmt.pct(r.rr)}</small>` : ''}</div>`).join('');
    const best = ss[0] && cs[0] ? `<p class="best">最好賣：尺寸 <b>${esc(ss[0].label)}</b>（${fmt.pct(ss[0][key] / tot)}）、顏色 <b>${esc(cs[0].label || '（空白）')}</b>（${fmt.pct(cs[0][key] / tot)}）</p>` : '';
    box.innerHTML = `<div class="panel-head"><h2>哪個尺寸、顏色賣最好</h2></div>${best}
      <div class="grid2 tight"><div class="share"><h3>尺寸</h3>${list(ss)}</div><div class="share"><h3>顏色</h3>${list(cs)}</div></div>
      ${ss.length > 1 && cs.length > 1 ? '<h3>尺寸 × 顏色（' + (key === 'qty' ? '賣出件數' : '銷貨金額') + '）</h3><div id="dwMatrix" class="db-scroll"></div>' : ''}
      <p class="hint">${key === 'qty' ? '依賣出件數排名（打 × 12）。' : '這個商品的單位不是件或打，改用銷貨金額排名。'}尺寸是從商品代號「/」「-」後面，或數字後面的字母判斷。</p>`;
    if (ss.length > 1 && cs.length > 1) {
      const p = E.pivot({ rows: ['size'], cols: 'color', measures: [key === 'qty' ? 'soldQty' : 'sales'], filter: { ...extra, dims } });
      const cTot = p.colTotals.map((v) => v[0]);
      const order = cTot.map((v, i) => i).sort((a, b) => cTot[b] - cTot[a]).slice(0, 12);
      const max = Math.max(1, ...p.rows.flatMap((r) => order.map((c) => r.vals[c][0] || 0)));
      $('#dwMatrix', box).innerHTML = `<table class="dt cmp heat"><tr><th>尺寸＼顏色</th>${order.map((c) => `<th class="n">${esc(p.colLabels[c] || '（空白）')}</th>`).join('')}<th class="n">合計</th></tr>` +
        p.rows.map((r) => `<tr><td class="lbl">${esc(r.labels[0])}</td>${order.map((c) => { const v = r.vals[c][0] || 0; return `<td class="n" style="--h:${(v / max).toFixed(2)}">${v ? nf0.format(v) : ''}</td>`; }).join('')}<td class="n"><b>${nf0.format(r.rowTotal[0])}</b></td></tr>`).join('') + '</table>';
    }
  }

  // 款號明細（2026-11-27 使用者要求：要看得到 7600 各尺寸、各顏色，和某一位客戶買 7600 的情形）
  //   上面可以選「哪位客戶」（全部／一位）和「期間」（全部／跟著業務、客戶、商品頁上面選的期間），下面的圖和尺寸 × 顏色都跟著變
  function openProduct(pr, level, opt = {}) {
    const code = S.E.ds.str[level].dict.indexOf(pr.code);
    const dims = { [level]: new Set([code]) };
    const cl = S.E.customers({ dims }, refYm()).list.sort((a, b) => b.sales - a.sales);
    const R = Period.range(S.E, refYm(), S.span);
    let ck = opt.ck != null && cl.some((c) => c.ck === opt.ck) ? opt.ck : null, per = opt.per || 'all';
    const html = kpiHtml([
      { k: '最近售出', v: ymLabel(pr.last), d: `滯銷 ${pr.idle} 個月` },
      { k: '第一筆售出', v: ymLabel(pr.first), d: `已賣 ${pr.tenure} 個月` },
      { k: '賣出數', v: fmt.qty(pr.qty), d: `近 12 個月 ${fmt.qty(pr.recentQty)}` },
      { k: '銷貨金額', v: fmt.big(pr.sales), d: `總毛利率 ${fmt.pct(pr.margin)}` },
      { k: '退貨金額', v: fmt.big(pr.returns), d: `退貨數 ${fmt.qty(pr.retQty)}` },
      { k: '購買客戶', v: nf0.format(pr.custs), d: `類別 ${pr.cat}` },
    ]) + `<div class="panel dw-pick"><div class="toolbar"><label class="inline">看哪位客戶 <select id="dwCust"><option value="">全部客戶（${nf0.format(cl.length)} 位）</option>${cl.map((c) => `<option value="${c.ck}">${esc(c.code + ' ' + c.name)}</option>`).join('')}</select></label>
        <label class="inline">期間 <select id="dwPer"><option value="all">全部期間</option><option value="span">${esc(R.label)}</option></select></label></div><p class="hint" id="dwPickSum"></p></div>
      <div class="panel" id="dwSize"></div>
      <div class="panel"><div class="panel-head"><h2>這段期間的賣出數 <span class="linked">${esc(R.label)}</span></h2></div><p class="hint" id="dwTrendHint"></p><div class="chart" id="dwTrend"></div></div>
      <div class="panel"><div class="panel-head"><h2>近 24 個月賣出數</h2></div><div class="chart" id="dwChart"></div></div>
      <div class="panel"><div class="panel-head"><h2>誰在買</h2><button class="btn" id="dwPivot">在樞紐分析中查看</button></div><p class="hint">點一位客戶 → 上面的尺寸、顏色只看這位客戶買的。</p><div id="dwTop"></div></div>`;
    openDrawer(pr.code, LEVEL_NAME[level] + `・${pr.big && !pr.big.startsWith('（') ? pr.big + '・' : ''}類別 ${pr.cat}`, html);
    const draw = () => {
      const d2 = ck == null ? dims : { ...dims, ck: new Set([ck]) };
      const extra = per === 'span' ? R.f : {};
      $('#dwCust').value = ck == null ? '' : String(ck); $('#dwPer').value = per;
      const t = S.E.pivot({ rows: ['ym'], cols: null, measures: ['soldQty', 'net'], filter: { ...extra, dims: d2 } }).rows.reduce((a, r) => [a[0] + r.vals[0][0], a[1] + r.vals[0][1]], [0, 0]);
      const who = ck == null ? '全部客戶' : esc((cl.find((c) => c.ck === ck) || {}).name || '');
      $('#dwPickSum').innerHTML = `${who}・${per === 'span' ? esc(R.label) : '全部期間'}：賣出 <b>${nf0.format(t[0])}</b> 件、淨銷售 <b>${fmt.money(t[1])}</b>`;
      renderSizeColor($('#dwSize'), d2, extra);
      drawerTrend(d2, 'soldQty', '賣出數', 'c4');
      const ms = monthlySeries(d2);
      Charts.render($('#dwChart'), { type: 'bar', labels: ms.labels, series: [{ name: '賣出數', values: ms.q, cls: 's1' }], fmt: fmt.int, axisFmt: fmt.axis });
    };
    draw();
    $('#dwCust').onchange = (e) => { ck = e.target.value === '' ? null : +e.target.value; draw(); };
    $('#dwPer').onchange = (e) => { per = e.target.value; draw(); };
    table($('#dwTop'), [
      { key: 'name', label: '客戶', get: (r) => r.code + ' ' + r.name }, { key: 'last', label: '最近購買', fmt: 'ym' },
      { key: 'qty', label: '賣出數', n: 1, fmt: 'qty' }, { key: 'sales', label: '銷貨金額', n: 1, fmt: 'money' },
    ], cl, { limit: 30, onRow: (c) => { ck = c.ck; draw(); $('.drawer-body').scrollTop = 0; } });
    $('#dwPivot').onclick = () => { closeDrawer(); S.pivot = { ...S.pivot, mode: 'agg', rows: ['ck'], col: 'year', measures: ['soldQty', 'net'], filters: { [level]: [code] } }; savePivot(); go('pivot'); };
  }

  // =====================================================
  // 資料與設定
  // =====================================================
  let worker = null;
  // ?t= 讓瀏覽器每次開網站都拿最新的 worker（GitHub Pages 會讓瀏覽器暫存 10 分鐘，剛更新時新舊會混在一起）
  const WORKER_URL = 'js/worker.js?t=' + Date.now();
  function getWorker() { if (!worker) worker = new Worker(WORKER_URL); return worker; }
  function runWorker(msg, transfer, onProgress) {
    busy++; busyAt = Date.now();
    return new Promise((resolve, reject) => {
      const w = getWorker();
      w.onmessage = (e) => {
        const d = e.data;
        if (d.type === 'progress') onProgress && onProgress(d);
        else if (d.type === 'error') { const er = new Error(d.message); er.code = d.code; reject(er); }
        else resolve(d);
      };
      w.onerror = (e) => reject(new Error(e.message || '背景處理失敗'));
      w.postMessage(msg, transfer || []);
    }).finally(() => { busy--; });
  }
  function showProgress(pct, text) {
    const p = $('#importProgress'); p.hidden = false;
    $('i', p).style.width = Math.round(pct * 100) + '%'; $('p', p).textContent = text;
  }

  // ---------- 密碼對話框 ----------
  // fields: [{ name, label, placeholder, autocomplete }]；check: { name, label, checked, hides: [欄位名] }
  // validate(values) 回傳錯誤訊息（可為 async）；關閉時清空輸入框，密碼不留在畫面上。
  // check 沒有 after 時放在最後；alt：第二個按鈕的文字（按了回傳的值會有 alt: true）；cancel：取消鈕的文字
  function ask({ title, desc, fields, check, submit = '確定', error = '', validate, alt, cancel = '取消' }) {
    return new Promise((resolve) => {
      const dlg = $('#dlg'), form = $('#dlgForm');
      form.innerHTML = `<h2>${esc(title)}</h2>${desc ? `<div class="desc">${desc}</div>` : ''}` +
        fields.map((f) => `<div data-f="${f.name}"><label class="field-label" for="dlg_${f.name}">${esc(f.label)}</label>` +
          `<input type="password" id="dlg_${f.name}" name="${f.name}" placeholder="${esc(f.placeholder || '')}" autocomplete="${f.autocomplete || 'off'}"></div>` +
          (check && check.after === f.name ? `<label class="check"><input type="checkbox" id="dlg_check" ${check.checked ? 'checked' : ''}>${esc(check.label)}</label>` : '')).join('') +
        (check && !check.after ? `<label class="check"><input type="checkbox" id="dlg_check" ${check.checked ? 'checked' : ''}>${esc(check.label)}</label>` : '') +
        `<p class="form-err" id="dlgErr" role="alert">${esc(error)}</p>` +
        `<div class="actions"><button type="button" class="btn" value="cancel" id="dlgCancel">${esc(cancel)}</button>${alt ? `<button type="button" class="btn" id="dlgAlt">${esc(alt)}</button>` : ''}<button class="btn primary" id="dlgOk">${esc(submit)}</button></div>`;
      const cb = $('#dlg_check', form);
      const sync = () => { if (cb) (check.hides || []).forEach((n) => { $(`[data-f="${n}"]`, form).hidden = cb.checked; }); };
      if (cb) cb.addEventListener('change', sync);
      sync();
      let done = false;
      const finish = (v) => {
        if (done) return; done = true;
        $$('input[type="password"]', form).forEach((i) => { i.value = ''; });
        if (dlg.open) dlg.close();
        form.innerHTML = '';
        resolve(v);
      };
      $('#dlgCancel', form).onclick = () => finish(null);
      dlg.oncancel = (e) => { e.preventDefault(); finish(null); };
      const run = async (isAlt) => {
        const v = {};
        fields.forEach((f) => { v[f.name] = $(`#dlg_${f.name}`, form).value; });
        if (cb) v[check.name] = cb.checked;
        if (isAlt) v.alt = true;
        const ok = $(isAlt ? '#dlgAlt' : '#dlgOk', form), old = ok.textContent;
        ok.disabled = true; ok.textContent = '處理中…';
        const msg = validate ? await validate(v) : '';
        ok.disabled = false; ok.textContent = old;
        if (msg) { $('#dlgErr', form).textContent = msg; return; }
        finish(v);
      };
      form.onsubmit = (e) => { e.preventDefault(); run(false); };
      if (alt) $('#dlgAlt', form).onclick = () => run(true);
      dlg.showModal();
      const first = fields.find((f) => !$(`[data-f="${f.name}"]`, form).hidden);
      if (first) $(`#dlg_${first.name}`, form).focus();
    });
  }
  const MIN_PW = 4;
  const newPwError = (a, b) => (a.length < MIN_PW ? `開啟密碼至少 ${MIN_PW} 個字` : a !== b ? '兩次輸入的密碼不一樣' : '');
  const VAULT_NOTE = '<p>資料會加密保存在這台裝置上，之後<strong>每次開啟軟體都要輸入開啟密碼</strong>。</p><p>密碼忘記時無法找回，只能清除資料後重新匯入。</p>';

  // 匯入時要的密碼：Excel 的開啟密碼（檔案有加密時）、軟體的開啟密碼（這台裝置還沒設定時）
  function askImportPasswords(fileName, needXls, needApp, error) {
    const fields = [];
    if (needXls) fields.push({ name: 'xls', label: 'Excel 開啟密碼', autocomplete: 'off' });
    if (needApp) fields.push({ name: 'app', label: '設定軟體開啟密碼', placeholder: `至少 ${MIN_PW} 個字`, autocomplete: 'new-password' }, { name: 'app2', label: '再輸入一次', autocomplete: 'new-password' });
    const desc = (needXls ? `<p>「${esc(fileName)}」有開啟密碼。密碼只用來在瀏覽器內解密，不會儲存或傳送，也不會產生沒加密的副本。</p>` : '') + (needApp ? VAULT_NOTE : '');
    return ask({
      title: needXls ? '輸入 Excel 密碼' : '設定開啟密碼', desc, fields, error, submit: '開始匯入',
      check: needXls && needApp ? { name: 'same', after: 'xls', label: '軟體開啟密碼也用這組', checked: true, hides: ['app', 'app2'] } : null,
      validate: (v) => {
        if (needXls && !v.xls) return '請輸入 Excel 密碼';
        if (needApp && !(needXls && v.same)) return newPwError(v.app, v.app2);
        return '';
      },
    }).then((v) => (v ? { xlsPw: needXls ? v.xls : null, appPw: needApp ? (needXls && v.same ? v.xls : v.app) : null, same: !!(needXls && needApp && v.same) } : null));
  }

  async function isCfbFile(file) {
    const h = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    return h[0] === 0xd0 && h[1] === 0xcf && h[2] === 0x11 && h[3] === 0xe0;
  }

  // 可以一次選多個檔案：總表一個，或系統原始資料 JMSSAL + JMSSBK（.DBF 或另存的 Excel）
  // ---------- 示範資料 ----------
  // 看示範時，任何會存檔、匯出、改密碼、蓋掉真正資料的動作都先擋下
  function demoBlock() { if (!S.demo) return false; toast('目前是示範資料。請先按上方的「回到我的資料」', 4000); return true; }
  async function startDemo() {
    closeDrawer();
    const buf = Dataset.serialize(Demo.build());
    S.demo = true;
    await loadBuffer(buf); // 不存檔
    $('#brandSub').textContent = '示範資料（假的）';
    $('#demoBar').hidden = false;
    go('overview');
    toast('已載入示範資料。全部是假的，不會儲存', 4000);
  }
  function exitDemo() { location.hash = '#data'; location.reload(); } // 重新整理：示範資料消失，真正的資料要輸入開啟密碼才會打開

  async function importXlsx(fileOrFiles, { force, quiet, noBackup } = {}) {
    if (demoBlock()) return;
    const files = (Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles]).filter(Boolean);
    if (!files.length) return;
    const file = files[0];
    const old = files.find((f) => /\.xls$/i.test(f.name));
    if (!force && old) { toast(`「${old.name}」是舊版 .xls 格式，無法讀取，請在 Excel「另存新檔」為 .xlsx 再匯入`, 5000); return; }
    const bad = files.find((f) => !/\.(xls[xm]|dbf|dvr)$/i.test(f.name));
    if (!force && bad) { toast(`「${bad.name}」不是 Excel（.xlsx）或 DBF 檔`, 4000); return; }
    if (files.some((f) => /\.dvr$/i.test(f.name))) { restoreRawBackup(files.find((f) => /\.dvr$/i.test(f.name))); return; }
    // 廠商進貨／退回廠商（JMSINC、JMSIBK）分開處理；和客戶出貨退貨一起選時，先匯客戶的、再匯廠商的
    if (!force) {
      const { buy, rest } = await splitBuy(files);
      if (buy.length) { if (rest.length) await importXlsx(rest, { force: true, quiet: true, noBackup: true }); await importBuy(buy, { backupFiles: files.filter((f) => /\.dbf$/i.test(f.name)) }); return; }
    }
    // 系統原始資料（.DBF）：第一次整份匯入，之後依單號加入／更新，最後問要不要加密備份
    if (files.every((f) => /\.dbf$/i.test(f.name))) { await addRawFiles(files, { backup: !noBackup }); return; }
    if (force && !quiet) toast('這是 Excel 檔，直接匯入', 3000);
    go('data');
    const names = files.map((f) => f.name).join('、');
    let encrypted = false; for (const f of files) if (await isCfbFile(f)) encrypted = true;
    let xlsPw = null, appPw = null, same = false;
    if (encrypted || !S.vault) {
      const r = await askImportPasswords(names, encrypted, !S.vault, '');
      if (!r) { toast('已取消匯入'); return; }
      ({ xlsPw, appPw, same } = r);
    }
    for (;;) {
      const t0 = performance.now();
      showProgress(0, '準備讀取 ' + names);
      try {
        const d = await runWorker({ type: 'ingest', files, password: xlsPw }, [], (s) => showProgress(s.pct || 0, `${s.stage}… ${s.rows ? nf0.format(s.rows) + ' 筆' : ''}`));
        xlsPw = null;
        if (d.classification) { appPw = null; showProgress(1, '這是商品類別代碼表，已套用'); await applyClassification(d.classification); return; }
        if (S.raw) { await chooseExcelMode(d.buf, names); return; } // 已經有資料：問要只更新檔案裡的月份，還是整份取代
        showProgress(1, '加密並儲存到這台裝置…');
        if (appPw) { S.vault = await Dataset.Vault.create(appPw); appPw = null; }
        await loadBuffer(d.buf, { name: names, save: true });
        const di = S.E.ds.dates;
        showProgress(1, `完成：${nf0.format(S.E.ds.nSales)} 筆進貨、${nf0.format(S.E.ds.nReturns)} 筆退貨，花了 ${((performance.now() - t0) / 1000).toFixed(1)} 秒` +
          (di.dated ? `。${nf0.format(di.dated)} 筆有實際日期，其中 ${nf0.format(di.moved)} 筆的單號月份和實際月份不同` : '') + (d.info && d.info.warning ? '。注意：' + d.info.warning : ''));
        toast('資料已更新，已加密保存在這台裝置');
        return;
      } catch (err) {
        worker && worker.terminate(); worker = null;
        if (err.code === 'BAD_PASSWORD' || err.code === 'NEED_PASSWORD') {
          showProgress(0, 'Excel 密碼不正確');
          const r = await askImportPasswords(names, true, false, err.code === 'BAD_PASSWORD' ? 'Excel 密碼不正確，請再試一次。' : '');
          if (!r) { xlsPw = appPw = null; showProgress(0, '已取消匯入'); return; }
          xlsPw = r.xlsPw;
          if (same) appPw = r.xlsPw; // 開啟密碼選擇「也用這組」時，跟著改成正確的 Excel 密碼
          continue;
        }
        xlsPw = appPw = null;
        showProgress(0, '讀取失敗：' + err.message);
        return;
      }
    }
  }

  // ---------- 廠商進貨（JMSINC）／退回廠商（JMSIBK）----------
  async function splitBuy(files) {
    let kinds;
    try { kinds = (await runWorker({ type: 'buySniff', files: files.map((f) => (f.bytes instanceof Uint8Array ? { name: f.name, bytes: f.bytes } : f)) }, [])).kinds; } catch (e) { worker && worker.terminate(); worker = null; kinds = files.map(() => 'sales'); }
    return { buy: files.filter((f, i) => kinds[i] === 'buy'), rest: files.filter((f, i) => kinds[i] !== 'buy') };
  }
  async function importBuy(files, { backup = true, backupFiles = null } = {}) {
    if (demoBlock()) return;
    go('data');
    const names = files.map((f) => f.name).join('、');
    if (!S.raw || !S.vault) { showProgress(0, `「${names}」是廠商進貨資料。請先匯入銷售資料（JMSSAL／JMSSBK 或總表），進貨資料會跟它一起加密保存在這台裝置。`); return; }
    let pw = null;
    for (const f of files) if (!(f.bytes instanceof Uint8Array) && await isCfbFile(f)) { const r = await askImportPasswords(names, true, false, ''); if (!r) { showProgress(0, '已取消匯入'); return; } pw = r.xlsPw; break; }
    showProgress(0, '讀取廠商進貨資料 ' + names);
    let d;
    for (;;) {
      try { d = await runWorker({ type: 'buyRead', files: files.map((f) => (f.bytes instanceof Uint8Array ? { name: f.name, bytes: f.bytes } : f)), password: pw }, [], (s2) => showProgress(s2.pct || 0, s2.stage || '讀取中')); pw = null; break; } catch (err) {
        worker && worker.terminate(); worker = null;
        if (err.code === 'BAD_PASSWORD' || err.code === 'NEED_PASSWORD') { const r = await askImportPasswords(names, true, false, 'Excel 密碼不正確，請再試一次。'); if (!r) { showProgress(0, '已取消匯入'); return; } pw = r.xlsPw; continue; }
        pw = null; showProgress(0, '讀取失敗：' + err.message); return;
      }
    }
    const add = d.buy, base = S.meta && S.meta.buy && S.meta.buy.n ? S.meta.buy : null;
    const P = Buy.plan(base, add);
    const nNew = P.nNew[0] + P.nNew[1], nUpd = P.nUpd[0] + P.nUpd[1], miss = P.missing;
    const ex = (arr, f) => arr.slice(0, 20).map(f).join('、') + (arr.length > 20 ? '…' : '');
    const rt = (g) => (!g ? '' : g.by === 'date' ? ROC_RANGE(g.from, g.to) : `單號月份 ${g.from === g.to ? ymLabel(g.from) : ymLabel(g.from) + '～' + ymLabel(g.to)}`);
    const rng = [P.range[0] && `進貨 ${rt(P.range[0])}`, P.range[1] && `退回 ${rt(P.range[1])}`].filter(Boolean).join('；');
    const vends = new Set(add.cols.vend).size;
    // 同一張單的品項總額加起來，應該等於單上的進貨總額（只寫在第一列）
    const sums = new Map();
    add.src.forEach((sv, i) => { const k = sv + '|' + add.cols.ord[i]; const o = sums.get(k) || { s: 0, t: 0 }; o.s += add.cols.amt[i]; if (add.cols.tot[i]) o.t = add.cols.tot[i]; sums.set(k, o); });
    const badTot = [...sums.entries()].filter(([, o]) => o.t && Math.abs(o.s - o.t) >= 1);
    const desc = `<p>「${esc(names)}」：<strong>${nf0.format(add.nIn)}</strong> 筆進貨、<strong>${nf0.format(add.nBk)}</strong> 筆退回廠商，${nf0.format(vends)} 家廠商（${esc(rng)}）。</p><ul>` +
      `<li>新的單：<strong>${nf0.format(nNew)}</strong> 張（進貨 ${nf0.format(P.nNew[0])}、退回 ${nf0.format(P.nNew[1])}），直接加入。</li>` +
      (nUpd ? `<li>網站裡已經有的單：${nf0.format(nUpd)} 張，改用新資料${P.nChanged ? `（其中 ${nf0.format(P.nChanged)} 張內容有變動）` : '（內容都一樣）'}。</li>` : '') + '</ul>' +
      (add.dated < add.n ? `<p class="hint">${nf0.format(add.n - add.dated)} 筆沒有打單日期，月份改用單號前 5 碼。</p>` : '') +
      (add.warning ? `<p class="warn">${esc(add.warning)}</p>` : '') +
      (badTot.length ? `<p class="warn">有 <strong>${nf0.format(badTot.length)}</strong> 張單的品項總額加起來，和單上的「進貨總額」不一樣：${esc(ex(badTot, ([k, o]) => `${k.slice(2)}（品項合計 ${fmt.money(o.s)}、單上 ${fmt.money(o.t)}）`))}。網站用品項總額加總，請到系統確認這幾張單。</p>`
        : '') + // 對得上就不顯示（使用者：進貨總額是系統加的，有錯再說）
      (miss.length ? `<p class="warn">這段期間內有 <strong>${nf0.format(miss.length)}</strong> 張單網站裡有、這次的檔案裡沒有，多半是系統裡已經作廢或刪除：${esc(ex(miss, (m) => (m.src ? '退回 ' : '') + m.ord))}</p><p class="hint">如果這次匯出的不是這段期間的全部資料，請不要勾選刪除。</p>` : '');
    const v = await ask({ title: '確認加入廠商進貨資料', desc, fields: [], submit: '加入',
      check: miss.length ? { name: 'del', label: `從網站刪除這 ${miss.length} 張系統裡已經沒有的單`, checked: false } : null });
    if (!v) { showProgress(0, '已取消，進貨資料沒有改變'); return; }
    showProgress(1, '合併並加密儲存到這台裝置…');
    const buy = Buy.merge(base, add, P, { removeMissing: !!v.del, name: names });
    await saveMeta({ buy });
    showProgress(1, `完成：進貨資料新增 ${nf0.format(nNew)} 張、更新 ${nf0.format(nUpd)} 張` + (v.del && miss.length ? `、刪除 ${nf0.format(miss.length)} 張` : '') +
      `，目前共 ${nf0.format(buy.src.filter((x) => !x).length)} 筆進貨、${nf0.format(buy.src.filter((x) => x).length)} 筆退回廠商（${ymLabel(S.BE.minYm)}～${ymLabel(S.BE.maxYm)}）` + (add.warning ? '。注意：' + add.warning : ''));
    toast('廠商進貨資料已加入，已加密保存在這台裝置');
    const bf = backupFiles || files.filter((f) => /\.dbf$/i.test(f.name));
    if (backup && bf.length) {
      let a = Infinity, b = 0; for (const x of add.cols.date) if (x) { if (x < a) a = x; if (x > b) b = x; }
      await offerRawBackup(bf, b ? { from: a, to: b } : null);
    }
  }

  // 已經有資料時匯入總表格式的 Excel：先列出檔案裡的月份，讓使用者選「只更新這些月份」（預設，其他月份不動）或「整份取代」
  async function chooseExcelMode(buf, names) {
    showProgress(1, '讀取完成，請在視窗選擇要怎麼匯入…');
    const add = Dataset.deserialize(buf);
    const { raw, stats: st } = Dataset.merge(Dataset.deserialize(S.raw), add, names);
    const isNew = new Set(st.newMonths);
    const replaced = st.months.length - st.newMonths.length;
    const desc = `<p>「${esc(names)}」裡有 <strong>${nf0.format(st.addSales)}</strong> 筆進貨、<strong>${nf0.format(st.addReturns)}</strong> 筆退貨，月份：</p>` +
      `<ul class="month-tags">${st.months.map((m) => `<li class="${isNew.has(m) ? 'new' : ''}">${ymLabel(m)}${isNew.has(m) ? '（新）' : '（取代）'}</li>`).join('')}</ul>` +
      `<ul><li><strong>只更新這些月份</strong>（建議）：標「新」的月份加進去${replaced ? `，標「取代」的月份換成這個檔案的內容（拿掉目前的 ${nf0.format(st.delSales)} 筆進貨、${nf0.format(st.delReturns)} 筆退貨）` : ''}，其他月份不動。同一個檔案加兩次也不會重複。完成後共 ${nf0.format(st.nSales)} 筆進貨、${nf0.format(st.nReturns)} 筆退貨。</li>` +
      `<li><strong>整份取代</strong>：網站裡目前的資料全部換成這個檔案（${nf0.format(add.nSales)} 筆進貨、${nf0.format(add.nReturns)} 筆退貨），檔案裡沒有的月份會不見。</li></ul>` +
      (st.noMonth ? `<p>另有 ${nf0.format(st.noMonth)} 筆的單號看不出月份，會直接加入。</p>` : '');
    const v = await ask({ title: '這份 Excel 要怎麼匯入？', desc, fields: [], submit: '只更新這些月份', alt: '整份取代' });
    if (!v) { showProgress(0, '已取消匯入，資料沒有改變'); return; }
    showProgress(1, '加密並儲存到這台裝置…');
    if (v.alt) {
      await loadBuffer(buf, { save: true });
      const di = S.E.ds.dates;
      showProgress(1, `完成：整份取代，目前共 ${nf0.format(S.E.ds.nSales)} 筆進貨、${nf0.format(S.E.ds.nReturns)} 筆退貨` +
        (di.dated ? `。${nf0.format(di.dated)} 筆有實際日期，其中 ${nf0.format(di.moved)} 筆的單號月份和實際月份不同` : ''));
    } else {
      await loadBuffer(Dataset.serialize(raw), { save: true });
      showProgress(1, `完成：加入 ${st.months.map(ymLabel).join('、')}，目前共 ${nf0.format(S.E.ds.nSales)} 筆進貨、${nf0.format(S.E.ds.nReturns)} 筆退貨`);
    }
    toast('資料已更新，已加密保存在這台裝置');
  }

  // ---------- 加入系統原始資料（JMSSAL／JMSSBK .DBF，任何期間）----------
  // 第一次（這台裝置還沒有資料）＝整份匯入；之後＝依單號加入／更新，業務員保留原本的（和總表更新工具相同）。
  // 完成後問要不要把原檔做成加密備份。files：File，或 { name, bytes }（從備份還原，只在記憶體）
  const ROC_RANGE = (a, b) => (a === b ? dayLabel(a) : `${dayLabel(a)}～${dayLabel(b)}`);
  function addRangeText(plan) {
    const t = (g) => (!g ? '' : g.by === 'date' ? ROC_RANGE(g.from, g.to) : `單號月份 ${g.from === g.to ? ymLabel(g.from) : ymLabel(g.from) + '～' + ymLabel(g.to)}`);
    return [plan.range[0] && `進貨 ${t(plan.range[0])}`, plan.range[1] && `退貨 ${t(plan.range[1])}`].filter(Boolean).join('；');
  }
  function dateSpan(raw) { // 新檔案的實際日期最早～最晚（做備份檔名用）
    let a = Infinity, b = 0; const d = raw.num.date;
    for (let r = 0; r < raw.n; r++) { const v = d[r]; if (v) { if (v < a) a = v; if (v > b) b = v; } }
    return b ? { from: a, to: b } : null;
  }
  async function addRawFiles(files, { backup = true } = {}) {
    if (demoBlock()) return;
    files = files.filter(Boolean);
    if (!files.length) return;
    go('data');
    const names = files.map((f) => f.name).join('、');
    showProgress(0, '準備讀取 ' + names);
    let d;
    try {
      d = await runWorker({ type: 'readAdd', files: files.map((f) => (f.bytes instanceof Uint8Array ? { name: f.name, bytes: f.bytes } : f)) }, [], (s) => showProgress(s.pct || 0, `${s.stage}… ${s.rows ? nf0.format(s.rows) + ' 筆' : ''}`));
    } catch (err) { worker && worker.terminate(); worker = null; showProgress(0, '讀取失敗：' + err.message); return; }
    const add = Dataset.deserialize(d.buf);
    const span = dateSpan(add);
    const warn = d.info && d.info.warning ? '。注意：' + d.info.warning : '';
    if (!S.raw) {
      // 第一次：整份匯入
      if (!add.nSales) { showProgress(0, '匯入失敗：找不到出貨資料（JMSSAL）。第一次匯入請把 JMSSAL 和 JMSSBK 一起選'); return; }
      if (!S.vault) {
        const r = await askImportPasswords(names, false, true, '');
        if (!r) { showProgress(0, '已取消匯入'); return; }
        S.vault = await Dataset.Vault.create(r.appPw);
      }
      showProgress(1, '加密並儲存到這台裝置…');
      await loadBuffer(d.buf, { save: true });
      const di = S.E.ds.dates;
      showProgress(1, `完成：${nf0.format(S.E.ds.nSales)} 筆進貨、${nf0.format(S.E.ds.nReturns)} 筆退貨` +
        (di.dated ? `。${nf0.format(di.dated)} 筆有實際日期，其中 ${nf0.format(di.moved)} 筆的單號月份和實際月份不同` : '') + warn);
      toast('資料已匯入，已加密保存在這台裝置');
    } else {
      showProgress(1, '讀取完成，請在視窗確認要加入的內容…');
      const base = Dataset.deserialize(S.raw);
      const plan = Dataset.planOrders(base, add);
      const nNew = plan.nNew[0] + plan.nNew[1], nUpd = plan.nUpd[0] + plan.nUpd[1];
      const ex = (arr, f) => arr.slice(0, 20).map(f).join('、') + (arr.length > 20 ? '…' : '');
      const repOrders = new Set(plan.repChanges.map((c) => c.src + c.ord)).size;
      const miss = plan.missing;
      const desc = `<p>「${esc(names)}」：${nf0.format(plan.addSales)} 筆進貨、${nf0.format(plan.addReturns)} 筆退貨（${esc(addRangeText(plan))}）。</p><ul>` +
        `<li>新的單：<strong>${nf0.format(nNew)}</strong> 張（進貨 ${nf0.format(plan.nNew[0])}、退貨 ${nf0.format(plan.nNew[1])}），直接加入。</li>` +
        (nUpd ? `<li>網站裡已經有的單：${nf0.format(nUpd)} 張，改用系統的新資料${plan.nChanged ? `（其中 ${nf0.format(plan.nChanged)} 張內容有變動）` : '（內容都一樣）'}${plan.nDateFill ? `，${nf0.format(plan.nDateFill)} 張補上實際日期` : ''}。</li>` : '') +
        (repOrders ? `<li>系統事後改了業務員的單：${nf0.format(repOrders)} 張，<strong>業務員保留原本的</strong>。例如：${esc(ex(plan.repChanges, (c) => `${c.ord}（原本 ${c.from} → 系統現在 ${c.to}）`))}</li>` : '') +
        '</ul>' +
        (miss.length ? `<p class="warn">這段期間內有 <strong>${nf0.format(miss.length)}</strong> 張單網站裡有、這次的檔案裡沒有，多半是系統裡已經作廢或刪除：${esc(ex(miss, (m) => (m.src ? '退貨 ' : '') + m.ord))}</p>` +
          '<p class="hint">如果這次匯出的不是這段期間的全部資料，請不要勾選刪除。</p>' : '');
      const v = await ask({ title: '確認加入新資料', desc, fields: [], submit: '加入',
        check: miss.length ? { name: 'del', label: `從網站刪除這 ${miss.length} 張系統裡已經沒有的單`, checked: false } : null });
      if (!v) { showProgress(0, '已取消加入，資料沒有改變'); return; }
      showProgress(1, '合併並加密儲存到這台裝置…');
      const { raw, removedMissing } = Dataset.mergeOrders(base, add, plan, { removeMissing: !!v.del, name: names });
      await loadBuffer(Dataset.serialize(raw), { save: true });
      showProgress(1, `完成：新增 ${nf0.format(nNew)} 張、更新 ${nf0.format(nUpd)} 張` + (removedMissing ? `、刪除 ${nf0.format(removedMissing)} 張` : '') +
        `，目前共 ${nf0.format(S.E.ds.nSales)} 筆進貨、${nf0.format(S.E.ds.nReturns)} 筆退貨` + warn);
      toast('新資料已加入，已加密保存在這台裝置');
    }
    if (backup) await offerRawBackup(files, span);
  }

  // 匯入完成後：問要不要把原檔原封不動加密成一個備份檔（.dvr），用目前的開啟密碼上鎖
  async function offerRawBackup(files, span) {
    if (!S.vault || S.demo) return;
    const names = files.map((f) => f.name).join('、');
    const v = await ask({
      title: '要把原始檔做成加密備份嗎？',
      desc: `<p>把「${esc(names)}」<strong>原封不動</strong>（包括 RECEIVE、PAY 這些網站沒用到的欄位）加密成一個備份檔，用<strong>目前的開啟密碼</strong>上鎖。沒有密碼打不開。</p>` +
        `<p>之後到「資料與設定」→「原始檔備份」，輸入密碼就能還原。</p><p>存好之後，就可以把電腦上的 ${esc(names)} 刪掉。</p>`,
      fields: [], submit: '存成加密備份', cancel: '不用',
    });
    if (!v) { toast(`沒有做備份。${names} 用完記得刪掉`, 5000); return; }
    try {
      const out = await Dataset.makeRawBackup(S.vault, files, { range: span });
      const now = new Date(), today = (now.getFullYear() - 1911) * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
      const tag = span ? (span.from === span.to ? String(span.from) : `${span.from}-${span.to}`) : String(today);
      const name = `原始資料備份_${tag}.dvr`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out], { type: 'application/octet-stream' }));
      a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      showProgress(1, `已存成加密備份「${name}」（${(out.length / 1e6).toFixed(1)} MB）。現在可以把 ${names} 刪掉了。`);
      toast(`加密備份已存好，現在可以刪掉 ${names}`, 6000);
    } catch (err) { toast('備份失敗：' + err.message, 6000); }
  }

  // 還原原始檔備份：輸入做備份當時的開啟密碼 → 直接匯入網站（不會產生沒加密的檔案），或存回原本的 DBF 檔
  async function restoreRawBackup(file) {
    if (demoBlock()) return;
    if (!file) return;
    go('data');
    const u8 = new Uint8Array(await file.arrayBuffer());
    if (!Dataset.isRawBackup(u8)) { toast('這不是原始檔備份（.dvr）', 4000); return; }
    let res = null;
    const v = await ask({
      title: '還原原始檔備份',
      desc: `<p>「${esc(file.name)}」。請輸入<strong>做備份當時</strong>的開啟密碼。</p>` +
        '<ul><li><strong>匯入網站</strong>（建議）：直接把資料讀進網站，電腦上不會出現沒加密的檔案。</li>' +
        '<li><strong>存回 DBF 檔</strong>：還原成和系統匯出一模一樣的 JMSSAL.DBF、JMSSBK.DBF（例如給總表更新工具用），用完記得刪掉。</li></ul>',
      fields: [{ name: 'pw', label: '開啟密碼', autocomplete: 'current-password' }],
      submit: '匯入網站', alt: '存回 DBF 檔',
      validate: async (x) => {
        if (!x.pw) return '請輸入密碼';
        try { res = await Dataset.openRawBackup(u8, x.pw); } catch (e) { return e.code === 'BAD_PASSWORD' ? '密碼不正確，請再試一次' : e.message; }
        return '';
      },
    });
    if (!v || !res) { res = null; return; }
    const names = res.files.map((f) => f.name).join('、');
    try {
      if (v.alt) {
        const blobs = res.files.map((f) => ({ name: f.name, url: URL.createObjectURL(new Blob([f.bytes], { type: 'application/octet-stream' })) }));
        blobs.forEach((b, i) => setTimeout(() => {
          const a = document.createElement('a'); a.href = b.url; a.download = b.name; a.click();
          setTimeout(() => URL.revokeObjectURL(b.url), 4000);
        }, i * 600));
        showProgress(1, `已還原成 ${names}，存在下載資料夾。這些檔案沒有加密，用完記得刪掉。`);
        toast('已存回原本的 DBF 檔', 5000);
        return;
      }
      if (!S.raw && !S.vault) S.vault = await Dataset.Vault.create(v.pw); // 這台裝置還沒有資料：開啟密碼沿用備份的密碼
      const fs3 = res.files.map((f) => ({ name: f.name, bytes: f.bytes.slice() }));
      const { buy, rest } = await splitBuy(fs3);
      if (rest.length) await addRawFiles(rest, { backup: false });
      if (buy.length) await importBuy(buy, { backup: false });
    } finally {
      v.pw = ''; res.files.forEach((f) => f.bytes.fill(0)); res = null;
    }
  }

  async function loadBuffer(buf, { save } = {}) {
    // 資料裡有 meta（分類表、固定費用、應收帳款）就用它；沒有（例如重新匯入整份總表）就沿用目前的
    let raw = Dataset.deserialize(buf);
    if (raw.meta) S.meta = raw.meta;
    else if (S.meta) { buf = Dataset.withMeta(buf, S.meta); raw = Dataset.deserialize(buf); }
    if (save) {
      if (S.demo) throw new Error('示範資料不會儲存');
      if (!S.vault) throw new Error('尚未設定開啟密碼');
      await saveVault(S.vault, buf); // 只存加密後的內容
    }
    S.raw = buf;
    S.E = new Engine(Dataset.hydrate(raw, S.meta, { ymMode: S.ymMode }));
    buildBE();
    if (S.ref && !S.E.ymIndex.has(S.ref)) S.ref = null;
    // 檢查樞紐設定中的期間仍有效
    const hasYm = (y) => S.E.ymIndex.has(y) || !!(S.BE && S.BE.ymIndex.has(y));
    if (S.pivot.from && !hasYm(S.pivot.from)) S.pivot.from = 0;
    if (S.pivot.to && !hasYm(S.pivot.to)) S.pivot.to = 0;
    S.pivot.filters = {}; S.cust.filters = {}; S.prod.filters = {}; S.cmp.filters = {}; S.today.date = null;
    $('#brandSub').textContent = `資料到 ${ymLabel(S.E.maxYm)}`;
    renderData();
  }

  // 更新 meta 並加密保存
  async function saveMeta(patch) {
    S.meta = { ...(S.meta || {}), ...patch };
    if (S.demo) { await loadBuffer(Dataset.withMeta(S.raw, S.meta)); return; } // 示範中：只改記憶體
    if (S.raw && S.vault) await loadBuffer(Dataset.withMeta(S.raw, S.meta), { save: true });
  }
  // 匯入商品類別代碼表（可以有開啟密碼）
  async function importClassification(file) {
    if (demoBlock()) return;
    if (!file) return;
    let pw = null;
    if (await isCfbFile(file)) { const r = await askImportPasswords(file.name, true, false, ''); if (!r) return; pw = r.xlsPw; }
    try {
      const d = await runWorker({ type: 'classify', file, password: pw }, []);
      await applyClassification(d.classification);
    } catch (e) {
      worker && worker.terminate(); worker = null;
      if (e.code === 'BAD_PASSWORD') { toast('Excel 密碼不正確'); return; }
      toast(e.message, 6000);
    }
  }
  async function applyClassification(c) {
    await saveMeta({ cat: { map: c.map, file: c.file || '', rows: c.rows, at: new Date().toISOString() } });
    renderData();
    toast(S.raw ? `已套用商品類別代碼表（${c.rows} 個代碼）` : `已讀取商品類別代碼表（${c.rows} 個代碼），匯入總表後會套用`, 4000);
  }
  function renderClassState() {
    const c = S.meta && S.meta.cat;
    $('#classState').innerHTML = c
      ? `已匯入「${esc(c.file || '分類表')}」，共 ${nf0.format(c.rows)} 個代碼（${new Date(c.at).toLocaleDateString('zh-TW')}）。` +
        (S.E ? `目前資料裡有 ${nf0.format(S.E.ds.str.cat.mapped.filter((x, i) => !x && S.E.ds.str.cat.dict[i] !== '（空白）').length)} 個類別代碼在表裡找不到名稱或大類（儀表板最下面有列出）。` : '')
      : '尚未匯入。匯入後，商品類別會顯示名稱，並可以看商品大類（男、女、童、配件）。';
    $('#classClear').hidden = !c;
    const m = S.meta || {};
    const B = S.meta && S.meta.buy;
    $('#buyState').innerHTML = B && B.n && S.BE ? `廠商進貨資料：${nf0.format(B.src.filter((x) => !x).length)} 筆進貨、${nf0.format(B.src.filter((x) => x).length)} 筆退回廠商，${nf0.format(S.BE.vname.size)} 家廠商（${ymLabel(S.BE.minYm)}～${ymLabel(S.BE.maxYm)}），在「進貨分析」看。` : '廠商進貨資料：還沒有。把 JMSINC、JMSIBK 丟進上面的「更新資料」。';
    $('#buyClear').hidden = !(B && B.n);
    $('#metaState').textContent = `每月固定費用：${m.fixedCost ? fmt.money(m.fixedCost) + ' 元' : '未填'}；應收帳款餘額：${m.ar ? fmt.money(m.ar.amount) + ' 元（' + ymLabel(m.ar.ym) + ' 月底）' : '未填'}。在儀表板的「損益兩平」「應收帳款天數」填寫。`;
  }

  function renderRepColors() {
    const box = $('#repColorPanel'); if (!box) return;
    box.hidden = !S.E; if (!S.E) return;
    colorOf('rep', ''); const reps = (S.E._colors.rep || []).filter((r) => r !== '' && r != null);
    const mine = (S.meta && S.meta.repColors) || {};
    $('#repColors').innerHTML = reps.map((r) => { const k = String(+r || r), cur = colorOf('rep', r);
      return `<div class="rc-row"><span class="rc-name"><i class="sw-dot ${cur}"></i>${esc(repName(r))}</span><span class="rc-pal">${Charts.PAL.map((c) => `<button type="button" class="sw-dot ${c}${c === cur ? ' on' : ''}" data-r="${esc(k)}" data-c="${c}" aria-label="${c}"></button>`).join('')}
        <button type="button" class="btn sm" data-r="${esc(k)}" data-c=""${mine[k] ? '' : ' disabled'}>自動</button></span></div>`; }).join('');
    $('#repColors').onclick = async (e) => {
      const b = e.target.closest('button[data-r]'); if (!b) return;
      const rc = { ...((S.meta && S.meta.repColors) || {}) };
      if (b.dataset.c) rc[b.dataset.r] = b.dataset.c; else delete rc[b.dataset.r];
      await saveMetaLight({ repColors: rc }); renderRepColors(); toast('已換顏色，所有圖都會跟著變');
    };
  }
  function renderData() {
    renderClassState(); renderRepColors();
    $$('#themePick button').forEach((b) => b.classList.toggle('on', b.dataset.theme === document.documentElement.dataset.theme));
    $('#lockState').textContent = S.vault
      ? '已啟用：資料加密保存在這台裝置上，每次開啟軟體都要輸入開啟密碼。'
      : '尚未設定：匯入 Excel（電腦）或開啟資料包（手機，會沿用資料包的密碼）時會設定。';
    $('#changePw').hidden = $('#lockNow').hidden = !S.vault;
    const f = $('#dataFacts');
    if (!S.E) { f.innerHTML = '<div><dt>目前狀態</dt><dd>尚未載入資料</dd></div>'; return; }
    const ds = S.E.ds;
    const items = [
      ['資料來源', ds.sourceName || '資料包'], ['轉換時間', new Date(ds.createdAt).toLocaleString('zh-TW')],
      ['資料期間', `${ymLabel(S.E.minYm)} – ${ymLabel(S.E.maxYm)}`], ['進貨筆數', nf0.format(ds.nSales)], ['退貨筆數', nf0.format(ds.nReturns)],
      ['客戶數', nf0.format(ds.str.ck.dict.length)], ['商品代號數', nf0.format(ds.str.sku.dict.length)],
    ];
    const last = ds.added && ds.added[ds.added.length - 1];
    if (last) items.splice(2, 0, ['最近加入', `${last.name}（${new Date(last.at).toLocaleDateString('zh-TW')}）`]);
    const dt = ds.dates || { dated: 0, moved: 0 };
    items.push(['實際日期', dt.dated ? `${nf0.format(dt.dated)} 筆有（共 ${nf0.format(ds.n)} 筆），其中 ${nf0.format(dt.moved)} 筆的單號月份和實際月份不同` : '這份資料沒有實際出貨日期（總表沒有 DELIVDATE），月份依單號']);
    f.innerHTML = items.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('') +
      `<div><dt>基準月（計算靜止、滯銷月數）</dt><dd><select id="dataRef"></select></dd></div>` +
      `<div class="wide"><dt>月份依據</dt><dd><div class="seg" id="ymMode"><button data-v="date" class="${S.ymMode === 'date' ? 'on' : ''}">實際出貨／退貨日期</button><button data-v="ord" class="${S.ymMode === 'ord' ? 'on' : ''}">單號</button></div>` +
      `<small class="muted">${dt.dated ? '預設依實際日期；沒有實際日期的資料改用單號前 5 碼判斷月份。' : '這份資料沒有實際日期，兩個選項結果相同。'}</small></dd></div>`;
    fillRefSelect($('#dataRef'));
    $('#ymMode').onclick = (e) => {
      const b = e.target.closest('button'); if (!b || b.dataset.v === S.ymMode) return;
      S.ymMode = b.dataset.v; store.set('ymMode', S.ymMode);
      loadBuffer(S.raw).then(() => toast(S.ymMode === 'date' ? '月份改依實際出貨／退貨日期' : '月份改依單號'));
    };
  }

  function bindData() {
    const drop = $('#drop'), fx = $('#fileXlsx');
    $('#pickXlsx').addEventListener('click', () => fx.click());
    fx.addEventListener('change', () => { importXlsx([...fx.files]); fx.value = ''; });
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => importXlsx([...e.dataTransfer.files]));
    const fc = $('#fileClass');
    $('#pickClass').addEventListener('click', () => fc.click());
    fc.addEventListener('change', () => { importClassification(fc.files[0]); fc.value = ''; });
    $('#classClear').addEventListener('click', async () => {
      if (demoBlock()) return; const m = { ...(S.meta || {}) }; delete m.cat; S.meta = m; if (S.raw) await loadBuffer(Dataset.withMeta(S.raw, m), { save: true }); renderData(); toast('已移除商品類別代碼表'); });
    $('#buyClear').addEventListener('click', async () => {
      if (demoBlock()) return;
      const b = $('#buyClear');
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '確定要移除？再按一次'; setTimeout(() => { delete b.dataset.sure; b.textContent = '移除廠商進貨資料'; }, 5000); return; }
      delete b.dataset.sure; b.textContent = '移除廠商進貨資料';
      const m = { ...(S.meta || {}) }; delete m.buy; S.meta = m; if (S.raw) await loadBuffer(Dataset.withMeta(S.raw, m), { save: true }); renderData(); toast('已移除廠商進貨資料');
    });
    $('#dbPeriod').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.dash.period = b.dataset.v; store.set('dash', S.dash); renderDashboard(); });
    const fb = $('#fileBak');
    $('#pickBak').addEventListener('click', () => fb.click());
    fb.addEventListener('change', () => { restoreRawBackup(fb.files[0]); fb.value = ''; });
    // 整個視窗也可拖放
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => { if (S.locked) { e.preventDefault(); return; } if (!drop.contains(e.target)) { e.preventDefault(); const fs2 = [...e.dataTransfer.files]; if (fs2.length) (fs2.some((x) => /\.dvp$/i.test(x.name)) || (fs2.length === 1 && !/\.(xls[xm]?|dbf|dvr)$/i.test(fs2[0].name)) ? openPackFile(fs2.find((x) => /\.dvp$/i.test(x.name)) || fs2[0]) : importXlsx(fs2)); } });
    $('#themePick').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setTheme(b.dataset.theme); });
    $('#packExport').addEventListener('click', async () => {
      if (demoBlock()) return;
      if (!S.raw) { toast('請先載入資料'); return; }
      const pw = $('#packPw').value;
      if (pw && pw.length < 6) { toast('密碼至少 6 碼'); return; }
      const btn = $('#packExport');
      if (!pw && !btn.dataset.sure) { btn.dataset.sure = '1'; btn.textContent = '不設密碼，再按一次匯出'; toast('沒有密碼的話，拿到檔案的人都能看到資料'); setTimeout(() => { delete btn.dataset.sure; btn.textContent = '匯出資料包'; }, 6000); return; }
      delete btn.dataset.sure; btn.textContent = '匯出資料包';
      toast('正在壓縮…');
      const size = await exportPack(pw, 'pack.dvp');
      toast(`已匯出資料包（${(size / 1e6).toFixed(1)} MB）`);
    });
    const fp = $('#filePack');
    $('#pickPack').addEventListener('click', () => fp.click());
    fp.addEventListener('change', () => { openPackFile(fp.files[0]); fp.value = ''; });
    $('#clearData').addEventListener('click', async () => {
      if (demoBlock()) return;
      const b = $('#clearData');
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '確定要清除？再按一次'; setTimeout(() => { delete b.dataset.sure; b.textContent = '清除這台裝置上的資料'; }, 5000); return; }
      delete b.dataset.sure; b.textContent = '清除這台裝置上的資料';
      await Dataset.Vault.clear(); store.set('bk', null); store.set('chg', 0); Dataset.idbDel(BK_HANDLE).catch(() => {}); bkHandle = null; S.E = null; S.raw = null; S.vault = null; S.meta = null; $('#brandSub').textContent = '尚未載入資料'; renderData(); toast('已清除這台裝置上的資料');
    });
    $('#backupNow').addEventListener('click', backupNow);
    $('#lockNow').addEventListener('click', () => location.reload()); // 金鑰只在記憶體中，重新載入就會上鎖
    $('#changePw').addEventListener('click', async () => {
      if (demoBlock()) return;
      if (!S.vault || !S.raw) return;
      const v = await ask({
        title: '更改開啟密碼', submit: '更改',
        fields: [{ name: 'cur', label: '目前的開啟密碼', autocomplete: 'current-password' }, { name: 'pw', label: '新的開啟密碼', placeholder: `至少 ${MIN_PW} 個字`, autocomplete: 'new-password' }, { name: 'pw2', label: '再輸入一次', autocomplete: 'new-password' }],
        validate: async (x) => {
          const e = newPwError(x.pw, x.pw2); if (e) return e;
          try { await Dataset.Vault.open(x.cur); } catch (er) { return er.code === 'BAD_PASSWORD' ? '目前的開啟密碼不正確' : er.message; }
          return '';
        },
      });
      if (!v) return;
      S.vault = await Dataset.Vault.create(v.pw);
      if (S.meta && S.meta.recvBk) { S.meta.recvBk = await RecvBackup.makeKeys(v.pw); S.raw = Dataset.withMeta(S.raw, S.meta); } // 自動備份的 Excel 也改用新密碼
      await Dataset.Vault.save(S.vault, S.raw);
      runBackup(false);
      toast('開啟密碼已更改');
    });
  }

  async function openPackBuffer(buf, pw) {
    if (Dataset.packNeedsPassword(buf) && !pw) { toast('這個資料包有密碼，請先輸入密碼'); $('#openPw').focus(); return false; }
    toast('正在開啟資料包…');
    const d = await runWorker({ type: 'unpack', buf, password: pw }, [buf]);
    // 開啟密碼沿用資料包的密碼；資料包沒有密碼時，請使用者設定一組
    let appPw = pw;
    if (!appPw) {
      const v = await ask({ title: '設定開啟密碼', desc: VAULT_NOTE, submit: '確定',
        fields: [{ name: 'pw', label: '設定軟體開啟密碼', placeholder: `至少 ${MIN_PW} 個字`, autocomplete: 'new-password' }, { name: 'pw2', label: '再輸入一次', autocomplete: 'new-password' }],
        validate: (x) => newPwError(x.pw, x.pw2) });
      if (!v) { toast('已取消'); return false; }
      appPw = v.pw;
    }
    S.vault = await Dataset.Vault.create(appPw); appPw = null;
    await loadBuffer(d.buf, { save: true }); markPack('open'); // 這份資料本來就有一個資料包檔案
    $('#openPw').value = '';
    toast(pw ? '資料包已載入。之後開啟軟體，請輸入資料包的密碼' : '資料包已載入', 5000); go('overview');
    return true;
  }
  // 手機上選到的檔案不一定是原本的資料包：可能被 LINE／雲端硬碟包成 zip、存成網頁，或選到了 Excel。
  // 先看檔案內容判斷，能處理的直接處理，不能處理的說清楚原因。
  async function openPackFile(file) {
    if (demoBlock()) return;
    if (!file) return;
    try {
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      const sig = String.fromCharCode(...head.slice(0, 4));
      if (sig === 'DVPK') { await openPackBuffer(await file.arrayBuffer(), $('#openPw').value); return; }
      if (sig === 'DVRB') { restoreRawBackup(file); return; } // 原始檔備份
      if (!file.size) throw new Error('這個檔案是空的（0 KB），可能還沒下載完成。請重新傳送一次資料包。');
      if (/\.dbf$/i.test(file.name)) { importXlsx([file]); return; } // 系統原始資料（DBF）
      if (head[0] === 0xd0 && head[1] === 0xcf) { importXlsx(file, { force: true }); return; } // 有密碼的 Excel
      if (sig.startsWith('PK')) {
        const zip = await XlsxStream.openZip(file);
        if (zip.entries['xl/workbook.xml']) { importXlsx(file, { force: true }); return; } // 選到的是 Excel，直接匯入
        const name = Object.keys(zip.entries).find((n) => /\.dvp$/i.test(n) && !/(^|\/)\._/.test(n));
        if (!name) throw new Error('這是壓縮檔，裡面沒有資料包（.dvp）。請重新傳送 pack.dvp。');
        const r = (await zip.stream(name)).getReader(); const parts = []; let len = 0;
        for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); len += value.length; }
        const buf = new Uint8Array(len); let k = 0; for (const x of parts) { buf.set(x, k); k += x.length; }
        if (String.fromCharCode(...buf.slice(0, 4)) !== 'DVPK') throw new Error('壓縮檔裡的 ' + name + ' 不是本軟體匯出的資料包');
        await openPackBuffer(buf.buffer, $('#openPw').value); return;
      }
      const txt = new TextDecoder().decode(new Uint8Array(await file.slice(0, 200).arrayBuffer())).trim().toLowerCase();
      if (txt.startsWith('<') || txt.includes('<html')) throw new Error('選到的是網頁，不是資料包本身。從雲端硬碟或 Email 要按「下載」把檔案存到手機，再選擇它。');
      throw new Error(`「${file.name}」（${(file.size / 1e6).toFixed(2)} MB）不是本軟體匯出的資料包。請確認選的是 pack.dvp；若還是不行，換一種方式傳送（例如 Email 附件或雲端硬碟下載）。`);
    } catch (e) { toast(e.message, 8000); }
  }

  // ---------- 開鎖畫面 ----------
  // mode = 'unlock'：輸入密碼解開；'setup'：舊版未加密的資料，先設定密碼再加密保存
  function lockScreen(mode, legacyBuf) {
    return new Promise((resolve) => {
      S.locked = true;
      const lock = $('#lock'), shell = $('.shell');
      const pw = $('#lockPw'), pw2 = $('#lockPw2'), err = $('#lockErr'), go1 = $('#lockGo');
      const setup = mode === 'setup';
      $('#lockSub').innerHTML = setup ? '為了保護資料，請設定開啟密碼。設定後資料會加密保存，<strong>每次開啟軟體都要輸入</strong>。' : '資料已上鎖，請輸入開啟密碼。';
      $('#lockPwLabel').textContent = setup ? '設定開啟密碼' : '開啟密碼';
      pw.autocomplete = setup ? 'new-password' : 'current-password';
      pw.placeholder = setup ? `至少 ${MIN_PW} 個字` : '';
      $('#lockPw2Wrap').hidden = !setup;
      go1.textContent = setup ? '設定並開啟' : '開啟';
      $('#lockForgot').textContent = setup ? '不想設定？' : '忘記密碼？';
      $('#lockForgotBox').hidden = true;
      shell.hidden = true; lock.hidden = false;
      pw.focus();
      const done = () => {
        pw.value = pw2.value = ''; err.textContent = '';
        lock.hidden = true; shell.hidden = false; S.locked = false;
        $('#lockForm').onsubmit = null;
        resolve();
      };
      $('#lockForm').onsubmit = async (e) => {
        e.preventDefault();
        err.textContent = '';
        if (setup) { const m = newPwError(pw.value, pw2.value); if (m) { err.textContent = m; return; } }
        else if (!pw.value) { err.textContent = '請輸入開啟密碼'; return; }
        go1.disabled = true; const label = go1.textContent; go1.textContent = setup ? '加密中…' : '解鎖中…';
        try {
          if (setup) {
            S.vault = await Dataset.Vault.create(pw.value);
            await loadBuffer(legacyBuf, { save: true });
          } else {
            const r = await Dataset.Vault.open(pw.value);
            S.vault = r.vault;
            await loadBuffer(r.buf);
          }
          done();
        } catch (er) {
          err.textContent = er.code === 'BAD_PASSWORD' ? '密碼不正確，請再試一次' : '無法開啟：' + er.message;
          pw.select();
        } finally { go1.disabled = false; go1.textContent = label; }
      };
      $('#lockForgot').onclick = () => { const b = $('#lockForgotBox'); b.hidden = !b.hidden; };
      const reset = $('#lockReset');
      reset.textContent = '清除資料，重新開始';
      reset.onclick = async () => {
        if (!reset.dataset.sure) { reset.dataset.sure = '1'; reset.textContent = '確定要清除？再按一次'; setTimeout(() => { delete reset.dataset.sure; reset.textContent = '清除資料，重新開始'; }, 5000); return; }
        delete reset.dataset.sure;
        await Dataset.Vault.clear(); store.set('bk', null); store.set('chg', 0); Dataset.idbDel(BK_HANDLE).catch(() => {}); bkHandle = null;
        S.E = null; S.raw = null; S.vault = null; S.meta = null;
        done();
        toast('已清除。電腦請重新匯入 Excel；手機請重新開啟資料包', 6000);
      };
    });
  }

  // ---------- 啟動 ----------
  async function boot() {
    setTheme(document.documentElement.dataset.theme || 'indigo');
    bindPivot(); bindCustomers(); bindProducts(); bindData(); bindReport(); bindReps(); bindAutoLock();
    $('#tdDay').addEventListener('change', (e) => { S.today.date = +e.target.value; renderToday(); });
    $('#demoStart').addEventListener('click', () => { startDemo().catch((e) => toast('示範資料載入失敗：' + e.message)); });
    $('#demoExit').addEventListener('click', exitDemo);
    $$('.tabs a').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); go(a.dataset.view); }));
    $('#navPlan').addEventListener('click', (e) => { const a = e.target.closest('a[data-view]'); if (a) { e.preventDefault(); go(a.dataset.view); } });
    window.addEventListener('hashchange', () => go(location.hash.slice(1) || 'home'));
    // 視窗大小改變：圖跟著重畫
    const redrawOf = { board: () => window.__board, overview: () => window.__today, compare: () => window.__cmp, reps: () => window.__reps };
    let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => {
      if (!S.E) return;
      if (redrawOf[S.view]) { const r = redrawOf[S.view](); if (r && r.redraw) r.redraw(); }
      if (S.view === 'dashboard') renderDashboard();
      if (S.view === 'report' && S.reportRedraw) S.reportRedraw();
    }, 200); });
    let back = ''; try { back = sessionStorage.getItem('dv.back') || ''; sessionStorage.removeItem('dv.back'); } catch (e) { /* 沒有就回主選單 */ }
    const start = back || 'home'; // 自動上鎖的，開鎖後回到原本那一頁；其他情況： 打開 App 一律先到主選單（2026-11-18 使用者要求；沒有資料時 go() 會改到資料與設定）
    try {
      if (await Dataset.Vault.exists()) { const un = lockScreen('unlock'); if (back) $('#lockSub').textContent = '太久沒動，已自動上鎖。請輸入開啟密碼，會回到原本那一頁。'; await un; lastAct = Date.now(); }
      else {
        const legacy = await Dataset.Vault.legacy(); // 舊版存下的未加密資料：先設定密碼加密
        if (legacy) await lockScreen('setup', legacy);
      }
    } catch (e) { console.warn(e); }
    go(start, { boot: true });
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  window.__app = S;
  window.__drill = dashDrill; // 測試用
  boot();
})();
