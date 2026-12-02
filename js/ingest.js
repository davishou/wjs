// 將 xlsx 的「原始進貨表」「原始退貨表」轉成欄式資料集（合併為一張事實表）。
(function (root) {
  const X = root.XlsxStream;

  // 依表頭名稱對應欄位（不依賴欄位字母，未來欄位順序變動也能讀）。
  // 支援兩種表頭：總表的中文表頭，以及系統原始資料（JMSSAL／JMSSBK）的英文欄位名稱。
  // 原始資料對照：DELIVNO 單號、CODE 商品類別、STYLE 商品代號、COLO 顏色、UNIT_NM 單位、PRICE 單價（成本）、OUTPRICE 售價、
  //   OUTQTY 數量、UNIT 單位(數字)、SALEGET 品項金額、ID 客戶代號、SNAME 客戶名、EMPNO 業務員、DELIVDATE 實際出貨／退貨日期。
  // 注意：總表 A 欄的表頭叫「出貨日期」，但內容其實是發貨單號，所以只當單號用。
  const COMMON = {
    cat: ['商品類別', 'CODE'], sku: ['商品代號', 'STYLE'], color: ['顏色代號', 'COLO'], unit: ['單位', 'UNIT_NM'],
    cost: ['單價', 'PRICE'], price: ['售價', 'OUTPRICE'], qty: ['數量', 'OUTQTY'], unitn: ['單位(數字)', 'UNIT'],
    cust: ['客戶代號', 'ID'], cname: ['客戶名', 'SNAME'], rep: ['業務員', 'EMPNO'],
    date: ['DELIVDATE', '實際出貨日期', '實際退貨日期', '實際日期'],
  };
  const SALES_COLS = { ord: ['出貨日期', '出貨單號', '單號', 'DELIVNO'], amt: ['品項總額', 'SALEGET'], ...COMMON };
  const RET_COLS = { ord: ['退貨單號', 'DELIVNO'], amt: ['退貨金額', 'SALEGET'], ...COMMON };
  const OPTIONAL = new Set(['rep', 'date']);
  const STR = ['ord', 'cat', 'sku', 'color', 'unit', 'cust', 'cname', 'rep'];
  const NUM = ['cost', 'price', 'qty', 'unitn', 'amt', 'date'];

  // 日期 → 民國 yyymmdd 整數（例如 1150801）。讀不出來回傳 0。
  // 接受：1150801（民國）、20260801（西元）、115/08/01、2026-08-01、Excel 日期序號
  const roc = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 0 && y < 300 ? y * 10000 + m * 100 + d : 0);
  function parseDate(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'number') {
      if (!isFinite(v) || v <= 0) return 0;
      const n = Math.round(v);
      if (n >= 19000101 && n <= 21001231) return roc(Math.floor(n / 10000) - 1911, Math.floor(n / 100) % 100, n % 100);
      if (n >= 100101 && n <= 2991231 && Math.floor(n / 100) % 100 >= 1 && Math.floor(n / 100) % 100 <= 12) return roc(Math.floor(n / 10000), Math.floor(n / 100) % 100, n % 100);
      if (n > 20000 && n < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000); return roc(d.getUTCFullYear() - 1911, d.getUTCMonth() + 1, d.getUTCDate()); }
      return 0;
    }
    const t = String(v).trim();
    const m = /^(\d{2,4})[\/\-.年](\d{1,2})[\/\-.月](\d{1,2})/.exec(t);
    if (m) { let y = +m[1]; if (y > 1911) y -= 1911; return roc(y, +m[2], +m[3]); }
    if (/^\d{5,8}$/.test(t)) return parseDate(+t);
    return 0;
  }

  class Dict {
    constructor() { this.map = new Map(); this.list = []; }
    code(s) {
      let c = this.map.get(s);
      if (c === undefined) { c = this.list.length; this.list.push(s); this.map.set(s, c); }
      return c;
    }
  }

  class Builder {
    constructor(cap) {
      this.n = 0; this.cap = cap;
      this.dicts = {}; this.s = {}; this.f = {};
      for (const k of STR) { this.dicts[k] = new Dict(); this.s[k] = new Int32Array(cap); }
      for (const k of NUM) this.f[k] = new Float64Array(cap);
      this.src = new Uint8Array(cap);
      this.dated = 0;
    }
    grow() {
      const cap = this.cap * 2;
      for (const k of STR) { const a = new Int32Array(cap); a.set(this.s[k]); this.s[k] = a; }
      for (const k of NUM) { const a = new Float64Array(cap); a.set(this.f[k]); this.f[k] = a; }
      const s = new Uint8Array(cap); s.set(this.src); this.src = s;
      this.cap = cap;
    }
  }

  function matchHeader(header, spec) {
    const idx = {};
    for (const key in spec) {
      idx[key] = -1;
      for (const name of spec[key]) {
        const i = header.findIndex((h) => (h || '').trim() === name);
        if (i >= 0) { idx[key] = i; break; }
      }
    }
    return idx;
  }

  // scan(handlers, progress)：逐列送出儲存格（Excel 工作表或 DBF）；label 用在錯誤訊息
  async function readTable(scan, sst, label, spec, srcCode, B, progress) {
    let header = null;
    let idxOf = null; // key -> col
    let colKey = null; // col -> key
    let rowVals = [];
    const blankStrCode = {};
    const sstCode = {}; // key -> Int32Array cache per sst index
    for (const k of STR) blankStrCode[k] = -1;
    let rowsRead = 0, emptyStreak = 0;
    const handlers = {
      maxCol: 200,
      stop: false,
      onCell(col, kind, val) {
        if (!header) { rowVals[col] = kind === 1 ? sst[val] : String(val); return; }
        const key = colKey[col];
        if (key === undefined) return;
        rowVals[col] = kind === 1 ? -1 - val : val; // 負數代表共用字串索引
        void key;
      },
      onRowEnd() {
        if (!header) {
          header = [];
          for (let i = 0; i < rowVals.length; i++) header[i] = rowVals[i] == null ? '' : String(rowVals[i]);
          idxOf = matchHeader(header, spec);
          const missing = Object.keys(idxOf).filter((k) => idxOf[k] < 0 && !OPTIONAL.has(k));
          if (missing.length) throw new Error('「' + label + '」找不到欄位：' + missing.map((k) => spec[k][0]).join('、'));
          colKey = [];
          let mx = 0;
          for (const k in idxOf) if (idxOf[k] >= 0) { colKey[idxOf[k]] = k; mx = Math.max(mx, idxOf[k]); }
          handlers.maxCol = mx + 1;
          handlers.want = new Uint8Array(mx + 1); for (const k in idxOf) if (idxOf[k] >= 0) handlers.want[idxOf[k]] = 1;
          rowVals = [];
          return;
        }
        const sv = rowVals[idxOf.sku], ov = rowVals[idxOf.ord];
        if (sv === undefined && ov === undefined) {
          rowVals = [];
          if (++emptyStreak > 5000 && rowsRead > 0) handlers.stop = true; // 後面都是空白列
          return;
        }
        emptyStreak = 0;
        if (B.n >= B.cap) B.grow();
        const r = B.n++;
        for (const k of STR) {
          const c = idxOf[k];
          const v = c >= 0 ? rowVals[c] : undefined;
          let code;
          if (v === undefined || v === null) {
            if (blankStrCode[k] < 0) blankStrCode[k] = B.dicts[k].code('');
            code = blankStrCode[k];
          } else if (typeof v === 'number' && v < 0 && Number.isInteger(v) && (v <= -1) && rowValsIsSst(c)) {
            const si = -1 - v;
            let cache = sstCode[k];
            if (!cache) { cache = sstCode[k] = new Int32Array(sst.length).fill(-1); }
            code = cache[si];
            if (code < 0) { code = cache[si] = B.dicts[k].code(String(sst[si]).trim()); }
          } else {
            code = B.dicts[k].code(String(v).trim());
          }
          B.s[k][r] = code;
        }
        for (const k of NUM) {
          const c = idxOf[k];
          let v = c >= 0 ? rowVals[c] : undefined;
          if (typeof v === 'number' && rowValsIsSst(c)) v = k === 'date' ? sst[-1 - v] : parseFloat(sst[-1 - v]);
          if (k === 'date') { B.f[k][r] = parseDate(v); if (B.f[k][r]) B.dated++; continue; }
          if (typeof v === 'string') v = parseFloat(v);
          B.f[k][r] = (v === undefined || v === null || Number.isNaN(v)) ? 0 : v;
        }
        B.src[r] = srcCode;
        rowsRead++;
        rowVals = [];
        sstFlags.fill(0);
      },
    };
    // 記錄哪些欄位值是共用字串（負數編碼與真正負數區分）
    const sstFlags = new Uint8Array(256);
    const origOnCell = handlers.onCell;
    handlers.onCell = function (col, kind, val) {
      if (header && kind === 1 && col < 256) sstFlags[col] = 1;
      else if (header && col < 256) sstFlags[col] = 0;
      origOnCell(col, kind, val);
    };
    function rowValsIsSst(c) { return sstFlags[c] === 1; }
    await scan(handlers, progress);
    return rowsRead;
  }

  function trim(a, n) { return a.length === n ? a : a.slice(0, n); }

  // 判斷一張表是出貨（0）還是退貨（1）：看表頭，回傳 -1 表示都不是
  function kindOfHeader(header) {
    const h = header.map((x) => String(x == null ? '' : x).trim());
    const has = (n) => h.includes(n);
    const okS = Object.entries(SALES_COLS).every(([k, names]) => OPTIONAL.has(k) || names.some(has));
    const okR = Object.entries(RET_COLS).every(([k, names]) => OPTIONAL.has(k) || names.some(has));
    const retHint = has('退貨單號') || has('退貨金額') || has('SERIES') || has('HOLD');
    if (okR && retHint) return 1;
    if (okS) return 0;
    if (okR) return 1;
    return -1;
  }
  async function headerOfSheet(zip, sst, path) {
    const row = []; let done = false;
    const h = { maxCol: 200, stop: false, onCell(c, kind, v) { if (!done) row[c] = kind === 1 ? sst[v] : v; }, onRowEnd() { done = true; h.stop = true; } };
    await X.scanSheet(zip, path, h);
    return row;
  }

  // 讀一個或多個檔案，合併成一張事實表。
  // sources：[{ src: File/Blob/Uint8Array, name, dbf: true|false }]
  //   Excel：找「原始進貨表／原始出貨表」「原始退貨表」工作表；找不到就依表頭判斷（例如 WPS 把 JMSSAL.DBF 另存的 Excel）
  //   DBF：JMSSAL（出貨）、JMSSBK（退貨），依欄位判斷
  // opts.allowNoSales：加入新資料時可以只有退貨（例如那幾天只匯出 JMSSBK）
  async function ingestFiles(sources, onStatus, opts = {}) {
    const t0 = Date.now();
    onStatus({ stage: '開啟檔案', pct: 0 });
    const tables = []; // { scan, sst, label, spec, src, size }
    const notes = [];
    for (const f of sources) {
      if (f.dbf) {
        const H = await self.Dbf.readHeader(f.src);
        const k = kindOfHeader(H.fields.map((x) => x.name));
        const kind = k >= 0 ? k : (/BK/i.test(f.name) ? 1 : /SAL/i.test(f.name) ? 0 : -1);
        if (kind < 0) throw new Error('「' + f.name + '」看起來不是出貨（JMSSAL）或退貨（JMSSBK）資料。欄位：' + H.fields.map((x) => x.name).join('、'));
        const stats = { bad: 0, text: 0 };
        tables.push({ src: kind, label: f.name, size: H.n * H.recLen, sst: [], spec: kind ? RET_COLS : SALES_COLS,
          scan: async (h, p) => { const st = await self.Dbf.scanDbf(f.src, h, p); stats.bad = st.bad; stats.text = st.text; }, stats });
        continue;
      }
      const zip = await X.openZip(f.src);
      const sheets = await X.listSheets(zip);
      const sst = X.parseSharedStrings(zip.entries['xl/sharedStrings.xml'] ? await zip.text('xl/sharedStrings.xml') : '');
      const find = (names) => sheets.find((s) => names.includes(s.name.trim()));
      let sSheet = find(['原始進貨表', '進貨表', '原始出貨表', '出貨表']);
      let rSheet = find(['原始退貨表', '退貨表']);
      if (!sSheet && !rSheet) {
        for (const sh of sheets) {
          if (!zip.entries[sh.path]) continue;
          const k = kindOfHeader(await headerOfSheet(zip, sst, sh.path));
          if (k === 0 && !sSheet) sSheet = sh; else if (k === 1 && !rSheet) rSheet = sh;
        }
      }
      const add = (sh, kind) => tables.push({ src: kind, label: (sources.length > 1 ? f.name + '：' : '') + sh.name, size: (zip.entries[sh.path] || {}).uncomp || 1, sst,
        spec: kind ? RET_COLS : SALES_COLS, scan: (h, p) => X.scanSheet(zip, sh.path, h, p) });
      if (sSheet) add(sSheet, 0);
      if (rSheet) add(rSheet, 1);
      if (!sSheet && !rSheet) notes.push(f.name + '（工作表：' + sheets.map((s) => s.name).join('、') + '）');
    }
    if (opts.allowNoSales && tables.length && !notes.length) { /* 只有退貨也可以 */ } else if (!tables.some((t) => t.src === 0)) {
      throw new Error('找不到出貨（進貨）資料。請選總表（有「原始進貨表」或「原始出貨表」），或系統匯出的 JMSSAL' + (sources.length > 1 ? '，可以和 JMSSBK 一起選' : '') + '。' + (notes.length ? '看不懂的檔案：' + notes.join('；') : ''));
    }
    tables.sort((a, b) => a.src - b.src); // 先出貨後退貨
    const B = new Builder(1 << 20);
    const tot = tables.reduce((s, t) => s + t.size, 0) || 1;
    let done = 0; const cnt = [0, 0];
    for (const t of tables) {
      const name = t.src ? '退貨' : '出貨';
      cnt[t.src] += await readTable(t.scan, t.sst, t.label, t.spec, t.src, B, (p, total) => onStatus({ stage: `讀取${name}資料（${t.label}）`, pct: (done + p * (t.size / (total || t.size))) / tot, rows: B.n }));
      done += t.size;
    }
    const n = B.n;
    const ds = {
      version: 1,
      createdAt: new Date().toISOString(),
      sourceName: sources.map((f) => f.name).join('、'),
      n, nSales: cnt[0], nReturns: cnt[1], dated: B.dated,
      str: {}, num: {},
      src: trim(B.src, n),
    };
    const bad = tables.reduce((s, t) => s + (t.stats ? t.stats.bad : 0), 0), text = tables.reduce((s, t) => s + (t.stats ? t.stats.text : 0), 0);
    if (text && bad / text > 0.02) ds.warning = 'DBF 裡的中文有一部分無法辨識，客戶名可能會有亂碼。';
    for (const k of STR) ds.str[k] = { dict: B.dicts[k].list, codes: trim(B.s[k], n) };
    for (const k of NUM) ds.num[k] = trim(B.f[k], n);
    ds.parseMs = Date.now() - t0;
    return ds;
  }
  // 舊的介面：一個 Excel
  function ingestXlsx(blob, onStatus, name) { return ingestFiles([{ src: blob, name: name || blob.name || '', dbf: false }], onStatus); }

  // ---- 商品類別代碼表（使用者另外提供的 Excel：商品類別(代碼)、商品類別、大類）----
  // 找到表頭同時有「代碼」與「大類」的工作表；回傳 { map: {代碼: [名稱, 大類]}, rows, sheet }，沒有就回傳 null
  async function readClassification(blob) {
    const zip = await X.openZip(blob);
    const sheets = await X.listSheets(zip);
    const sst = X.parseSharedStrings(zip.entries['xl/sharedStrings.xml'] ? await zip.text('xl/sharedStrings.xml') : '');
    for (const sh of sheets) {
      if (!zip.entries[sh.path]) continue;
      const rows = []; let cur = [];
      const h = {
        maxCol: 12, stop: false,
        onCell(col, kind, val) { cur[col] = kind === 1 ? sst[val] : val; },
        onRowEnd() { rows.push(cur); cur = []; if (rows.length > 20000) h.stop = true; },
      };
      await X.scanSheet(zip, sh.path, h);
      const hi = rows.findIndex((r) => r && r.some((v) => String(v || '').includes('大類')));
      if (hi < 0) continue;
      const head = rows[hi].map((v) => String(v == null ? '' : v).trim());
      const ci = head.findIndex((v) => v.includes('代碼'));
      const bi = head.findIndex((v) => v.includes('大類'));
      const ni = head.findIndex((v, i) => i !== ci && i !== bi && v.includes('類別'));
      if (ci < 0 || bi < 0) continue;
      const map = {}; let n = 0;
      for (const r of rows.slice(hi + 1)) {
        if (!r || r[ci] == null || String(r[ci]).trim() === '') continue;
        const t = String(r[ci]).trim();
        const code = t === '(空白)' || t === '（空白）' ? '' : (/^\d$/.test(t) ? '0' + t : t);
        const name = ni >= 0 && r[ni] != null ? String(r[ni]).trim() : '';
        const big = r[bi] != null ? String(r[bi]).trim() : '';
        if (!name && !big) continue; // 沒有名稱也沒有大類的代碼，當作未分類
        map[code] = [name, big]; n++;
      }
      if (n) return { map, rows: n, sheet: sh.name };
    }
    return null;
  }
  // 這個 Excel 是總表（有原始進貨表）還是分類表？
  async function detectKind(blob) {
    const zip = await X.openZip(blob);
    const sheets = await X.listSheets(zip);
    const names = sheets.map((s) => s.name.trim());
    if (names.some((n) => ['原始進貨表', '進貨表', '原始出貨表', '出貨表', '原始退貨表', '退貨表'].includes(n))) return 'master';
    const sst = X.parseSharedStrings(zip.entries['xl/sharedStrings.xml'] ? await zip.text('xl/sharedStrings.xml') : '');
    for (const sh of sheets) if (zip.entries[sh.path] && kindOfHeader(await headerOfSheet(zip, sst, sh.path)) >= 0) return 'master';
    return 'other';
  }

  // ---- 客戶應收帳款明細表（每個月一張工作表，一張裡有好幾塊：標題「115 年 01 月 客戶應收帳款明細表 新竹 地區 / 業務員: 22」＋表頭「代號…」＋客戶列＋「總計」）----
  // 依表頭名稱對欄（不依欄位字母）；同一張表可以左右並排兩塊。回傳 { rows, months, blocks }
  const RECV_COLS = [['代號', 'code'], ['客戶名稱', 'name'], ['應收帳款', 'ar'], ['退貨金額', 'ret'], ['補價金額', 'bu'], ['折率金額', 'disc'], ['折讓金額', 'disc'],
    ['稅金', 'tax'], ['其他', 'other'], ['尾數', 'other'], ['實收金額', 'paid'], ['備註', 'note'], ['前先入', 'preAdv'], ['前溢入', 'preOver'], ['溢入', 'over'], ['保留', 'hold'],
    ['不足', 'short'], ['多入', 'more'], ['運金', 'freight']];
  async function readRecvBook(src) {
    const X = root.XlsxStream;
    const zip = await X.openZip(src);
    const sheets = await X.listSheets(zip);
    const sst = X.parseSharedStrings(zip.entries['xl/sharedStrings.xml'] ? await zip.text('xl/sharedStrings.xml') : '');
    const out = [], months = new Set(); let blocks = 0, backup = null;
    for (const sh of sheets) {
      if (!zip.entries[sh.path]) continue;
      if (sh.name === '網站還原用') {
        // 網站自動備份的完整資料（js/recv-backup.js）：A 欄第 2 列起接起來是 JSON
        let txt = '', cur = '';
        await X.scanSheet(zip, sh.path, { maxCol: 1, stop: false, onCell(col, kind, val) { cur = kind === 1 ? sst[val] : val; }, onRowEnd(rn) { if (rn >= 2 && cur != null) txt += String(cur); cur = ''; } });
        try { const o = JSON.parse(txt); if (o && o.app === 'wjs-recv' && Array.isArray(o.rows)) backup = o; } catch (e) { /* 不是完整的備份，照一般的表讀 */ }
        continue;
      }
      const grid = new Map(); let cur = [];
      const h = { maxCol: 70, stop: false, onCell(col, kind, val) { cur[col] = kind === 1 ? sst[val] : val; }, onRowEnd(rn) { grid.set(rn, cur); cur = []; } };
      await X.scanSheet(zip, sh.path, h);
      const rowNums = [...grid.keys()].sort((a, b) => a - b);
      const str = (r, c) => { const row = grid.get(r); const v = row ? row[c] : null; return v == null ? '' : String(v).trim(); };
      const num = (v) => (typeof v === 'number' ? v : v == null || v === '' ? 0 : (Number(String(v).replace(/[,$\s]/g, '')) || 0));
      for (const r of rowNums) {
        const row = grid.get(r);
        row.forEach((v, c) => {
          if (String(v == null ? '' : v).trim() !== '代號') return;
          // 標題在表頭上面幾列、同一欄
          let title = '';
          for (let k = 1; k <= 4 && !title; k++) { const t = str(r - k, c); if (t.includes('明細表')) title = t; }
          const m = title.match(/(\d{2,3})\s*年\s*(\d{1,2})\s*月/);
          let ym = m ? +m[1] * 100 + +m[2] : 0;
          if (!ym) return;
          const region = ((title.split('明細表')[1] || '').split('地區')[0] || '').trim();
          const rm = title.match(/業務員[:：]\s*([^\s]+)/); const rep = rm ? rm[1].trim() : '';
          const col = {};
          for (let cc = c; cc < c + 30; cc++) {
            const t = str(r, cc).replace(/[\s(（][+\-－＋][)）]|\s/g, '');
            const hit = RECV_COLS.find(([n]) => t === n || t.replace(/[()（）+\-－＋]/g, '') === n);
            if (hit && col[hit[1]] == null) col[hit[1]] = cc;
          }
          if (col.code == null || col.ar == null || col.paid == null) return;
          blocks++; months.add(ym);
          let last = null; // 代號是「-------」的列 = 上一位客戶的第二、三行（同一位客戶），金額要算進去
          for (const rr of rowNums) {
            if (rr <= r) continue;
            let code = str(rr, col.code);
            if (code.includes('總計') || code.includes('代號') || code.includes('明細表')) break;
            if (!code) continue;
            const cont = /^[-—_=－]+$/.test(code);
            if (cont && !last) continue;
            let name = col.name != null ? str(rr, col.name) : '';
            if (cont) { code = last.code; if (!name || /^[-—_=－]+$/.test(name)) name = last.name; }
            const o = { ym, code, name, region, rep, note: col.note != null ? str(rr, col.note) : '' };
            if (cont) o.cont = true;
            let any = !!o.note;
            for (const [, k] of RECV_COLS) { if (k === 'code' || k === 'name' || k === 'note' || col[k] == null) continue; const g = grid.get(rr); o[k] = num(g ? g[col[k]] : 0); if (o[k]) any = true; }
            if (!cont) last = { code, name };
            if (any) out.push(o);
          }
        });
      }
    }
    return { rows: out, months: [...months].sort((a, b) => a - b), blocks, backup };
  }

  // ---- 廠商進貨（JMSINC）／退回廠商（JMSIBK）（2026-11-17）----
  // 使用者給的範本（另存的 Excel）表頭：進貨日期（其實是單號）、DELIVORD、商品類別、商品代號、顏色代號、單位、TRAN_RATE、單價、成本、數量、單位(數字)、
  //   品項總額、RECDATE、RECEIVE、TOTBKPAY、PAY、CNFLAG、NRCHKDATE、NRRANGE、ALLOW、廠商代號、廠商名、進貨總額（只在每張單第一列）、實際打單日期／打單日期。
  //   JMSIBK 在單號後面多一欄 SERIES。
  // 依表頭名稱對欄；DBF 的英文欄位名稱還沒看過，所以 DBF 的欄位順序和範本一樣（用 DELIVORD、TRAN_RATE、NRRANGE… 這些英文欄名確認）時，改依位置對。
  const BUY_COLS = {
    ord: ['進貨日期', '進貨單號', '退貨日期', '退貨單號', '單號', 'DELIVNO'], ln: ['DELIVORD'],
    cat: ['商品類別', 'CODE'], sku: ['商品代號', 'STYLE'], color: ['顏色代號', '顏色', 'COLO'], unit: ['單位', 'UNIT_NM'],
    tran: ['TRAN_RATE'], price: ['單價', 'PRICE'], cost: ['成本', 'COST', 'INPRICE'], qty: ['數量', 'INQTY', 'QTY', 'OUTQTY'], unitn: ['單位(數字)', 'UNIT'],
    amt: ['品項總額', '品項金額', '退貨金額', 'INGET', 'SALEGET'], pay: ['PAY'],
    vend: ['廠商代號', 'FACNO', 'VENDNO', 'ID'], vname: ['廠商名', '廠商名稱', 'FNAME', 'SNAME'], tot: ['進貨總額', '退貨總額', 'AMOUNT'],
    date: ['實際打單日期', '打單日期', '實際進貨日期', '實際退貨日期', 'DELIVDATE'],
  };
  const BUY_NEED = ['ord', 'sku', 'qty', 'amt', 'vend'];
  // 範本的欄位順序（JMSINC）；null = 網站不用的欄位
  const BUY_ORDER = ['ord', 'ln', 'cat', 'sku', 'color', 'unit', 'tran', 'price', 'cost', 'qty', 'unitn', 'amt', null, null, null, 'pay', null, null, null, null, 'vend', 'vname', 'tot', 'date'];
  const BUY_ANCHOR = { 1: 'DELIVORD', 6: 'TRAN_RATE', 12: 'RECDATE', 13: 'RECEIVE', 14: 'TOTBKPAY', 15: 'PAY', 16: 'CNFLAG', 17: 'NRCHKDATE', 18: 'NRRANGE', 19: 'ALLOW' };
  const BUY_STR = ['ord', 'ln', 'cat', 'sku', 'color', 'unit', 'vend', 'vname'];
  const up = (h) => h.map((x) => String(x == null ? '' : x).trim());
  // 表頭是不是廠商進退貨：有「廠商代號／廠商名」，或有 NRRANGE、ALLOW、CNFLAG 這類只有進貨表才有的欄位（客戶出貨表 JMSSAL 有 EMPNO、OUTPRICE）
  function isBuyHeader(header, name) {
    const h = up(header), has = (n) => h.includes(n);
    if (/JMSI(NC|BK)/i.test(name || '')) return true;
    if (has('廠商代號') || has('廠商名')) return true;
    if (has('EMPNO') || has('OUTPRICE') || has('客戶代號') || has('業務員')) return false;
    return ['NRRANGE', 'ALLOW', 'CNFLAG', 'NRCHKDATE'].filter(has).length >= 3;
  }
  // 0 進貨、1 退回廠商
  const buyKind = (header, name) => (/IBK/i.test(name || '') || up(header)[1] === 'SERIES' || up(header).includes('退貨單號') ? 1 : 0);
  function buyIndex(header, dbf) {
    const h = up(header);
    const shift = h[1] === 'SERIES' ? 1 : 0; // JMSIBK 多一欄 SERIES
    const anchors = Object.entries(BUY_ANCHOR).filter(([i, n]) => h[+i + (+i > 0 ? shift : 0)] === n).length;
    const idx = {};
    if (dbf && anchors >= 8) {
      BUY_ORDER.forEach((k, i) => { if (k) idx[k] = i + (i > 0 ? shift : 0); });
      const d = h.indexOf('DELIVDATE'); if (d >= 0) idx.date = d;
      return { idx, by: 'pos' };
    }
    for (const k in BUY_COLS) { idx[k] = -1; for (const n of BUY_COLS[k]) { const i = h.indexOf(n); if (i >= 0) { idx[k] = i; break; } } }
    return { idx, by: 'name' };
  }
  // 讀一張表：回傳 { rows: [{…}], kind, by }
  async function readBuyTable(scan, sst, label, name, dbf) {
    let header = null, idx = null, cur = [], kind = 0, by = 'name';
    const rows = []; let empty = 0;
    const h = {
      maxCol: 60, stop: false,
      onCell(c, k, v) { cur[c] = k === 1 ? sst[v] : v; },
      onRowEnd() {
        if (!header) {
          header = up(cur); cur = [];
          ({ idx, by } = buyIndex(header, dbf));
          const miss = BUY_NEED.filter((k) => idx[k] == null || idx[k] < 0);
          if (miss.length) throw new Error('「' + label + '」找不到欄位：' + miss.map((k) => BUY_COLS[k][0]).join('、') + '。欄位：' + header.filter(Boolean).join('、'));
          kind = buyKind(header, name);
          return;
        }
        const g = (k) => (idx[k] != null && idx[k] >= 0 ? cur[idx[k]] : undefined);
        const ord = g('ord'), sku = g('sku');
        if ((ord == null || String(ord).trim() === '') && (sku == null || String(sku).trim() === '')) { cur = []; if (++empty > 2000 && rows.length) h.stop = true; return; }
        empty = 0;
        const o = {};
        for (const k of BUY_STR) { const v = g(k); o[k] = v == null ? '' : String(typeof v === 'number' && k === 'ord' ? Math.round(v) : v).trim(); }
        for (const k of ['tran', 'price', 'cost', 'qty', 'unitn', 'amt', 'tot']) { const v = g(k); const x = typeof v === 'number' ? v : parseFloat(v); o[k] = Number.isFinite(x) ? x : 0; }
        const p = g('pay'); o.pay = p === true || p === 1 || /^(T|Y|TRUE|1)$/i.test(String(p == null ? '' : p)) ? 1 : 0;
        o.date = parseDate(g('date'));
        rows.push(o); cur = [];
      },
    };
    await scan(h);
    return { rows, kind, by };
  }
  // 讀廠商進退貨檔（DBF 或 Excel，可以一次好幾個）。回傳 { src: [], cols: {…}, n, nIn, nBk, dated, by, warning }
  async function readBuyFiles(sources, onStatus) {
    const all = [[], []]; let bad = 0, text = 0; const by = new Set();
    for (const f of sources) {
      if (onStatus) onStatus({ stage: '讀取 ' + f.name, pct: 0 });
      const tabs = [];
      if (f.dbf) {
        const H = await self.Dbf.readHeader(f.src);
        const head = H.fields.map((x) => x.name);
        if (!isBuyHeader(head, f.name)) throw new Error('「' + f.name + '」看起來不是廠商進貨（JMSINC）或退回廠商（JMSIBK）的資料。欄位：' + head.join('、'));
        tabs.push({ label: f.name, sst: [], dbf: true, scan: async (h) => { const st = await self.Dbf.scanDbf(f.src, h); bad += st.bad; text += st.text; } });
      } else {
        const zip = await X.openZip(f.src);
        const sheets = await X.listSheets(zip);
        const sst = X.parseSharedStrings(zip.entries['xl/sharedStrings.xml'] ? await zip.text('xl/sharedStrings.xml') : '');
        for (const sh of sheets) {
          if (!zip.entries[sh.path]) continue;
          const head = await headerOfSheet(zip, sst, sh.path);
          if (isBuyHeader(head, f.name + ' ' + sh.name)) tabs.push({ label: (sources.length > 1 ? f.name + '：' : '') + sh.name, sst, dbf: false, scan: (h) => X.scanSheet(zip, sh.path, h) });
        }
        if (!tabs.length) throw new Error('「' + f.name + '」裡找不到廠商進退貨的表（要有「廠商代號」欄）');
      }
      for (const t of tabs) {
        const r = await readBuyTable(t.scan, t.sst, t.label, f.name + ' ' + t.label, t.dbf);
        by.add(r.by); for (const o of r.rows) all[r.kind].push(o);
      }
    }
    const rows = all[0].concat(all[1]);
    const out = { n: rows.length, nIn: all[0].length, nBk: all[1].length, src: rows.map((_, i) => (i < all[0].length ? 0 : 1)), by: [...by].join(','), dated: rows.filter((o) => o.date).length, cols: {} };
    for (const k of BUY_STR) out.cols[k] = rows.map((o) => o[k]);
    for (const k of ['tran', 'price', 'cost', 'qty', 'unitn', 'amt', 'tot', 'pay', 'date']) out.cols[k] = rows.map((o) => o[k]);
    if (text && bad / text > 0.02) out.warning = 'DBF 裡的中文有一部分無法辨識，廠商名可能會有亂碼。';
    if (!rows.length) throw new Error('檔案裡沒有任何進貨或退回廠商的資料');
    return out;
  }
  // 分辨檔案：'buy' 廠商進退貨、'sales' 其他（客戶出貨退貨、總表、分類表…）。有開啟密碼的 Excel 看不到表頭，只看檔名
  async function sniffBuy(f) {
    if (/JMSI(NC|BK)/i.test(f.name || '')) return 'buy';
    if (f.encrypted) return 'sales';
    if (f.dbf) { const H = await self.Dbf.readHeader(f.src); return isBuyHeader(H.fields.map((x) => x.name), f.name) ? 'buy' : 'sales'; }
    const zip = await X.openZip(f.src);
    const sheets = await X.listSheets(zip);
    if (sheets.some((s) => ['原始進貨表', '進貨表', '原始出貨表', '出貨表', '原始退貨表', '退貨表'].includes(s.name.trim()))) return 'sales';
    const sst = X.parseSharedStrings(zip.entries['xl/sharedStrings.xml'] ? await zip.text('xl/sharedStrings.xml') : '');
    for (const sh of sheets.slice(0, 6)) if (zip.entries[sh.path] && isBuyHeader(await headerOfSheet(zip, sst, sh.path), '')) return 'buy';
    return 'sales';
  }

  // 客戶基本資料（2026-12-02 使用者的 Excel）：最後一個工作表「ALL」，依欄位位置：
  //   A 業務代碼、B 客戶代碼、C 客戶名、D 客戶全名、E 地址和電話、F 負責人、G 其他聯絡人。表頭列（B 欄不是代碼）自動略過。
  async function readCustBook(src) {
    const X = root.XlsxStream;
    const zip = await X.openZip(src);
    const sheets = (await X.listSheets(zip)).filter((s) => zip.entries[s.path]);
    if (!sheets.length) return { rows: [], sheet: '' };
    const sh = sheets.find((s) => String(s.name).trim().toUpperCase() === 'ALL') || sheets[sheets.length - 1];
    const sst = X.parseSharedStrings(zip.entries['xl/sharedStrings.xml'] ? await zip.text('xl/sharedStrings.xml') : '');
    const rows = []; let cur = [];
    const txt = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
    await X.scanSheet(zip, sh.path, { maxCol: 7, stop: false,
      onCell(col, kind, val) { cur[col] = kind === 1 ? sst[val] : val; },
      onRowEnd() {
        const [rep, code, name, full, addrTel, owner, other] = [0, 1, 2, 3, 4, 5, 6].map((i) => txt(cur[i])); cur = [];
        if (!code || /代[碼號]|編號|客戶/.test(code)) return; // 空白列、表頭列
        if (!name && !full && !addrTel && !owner && !other) return;
        rows.push({ rep, code, name, full, addrTel, owner, other });
      } });
    return { rows, sheet: sh.name, sheets: sheets.length };
  }
  // 年報 Excel（2026-12-02 使用者的格式，見 CLAUDE.md「年度三大報表」）：
  //   「年報表」：第一列有 110、111…（民國年）的欄是金額，右邊一欄是百分比（營業成本那列右邊是成本率）；A 欄項目、B 欄子項目；紅字 = 推估
  //   「應收帳款總表」：「113年」那欄起 8 欄一塊；每塊上一列是標題「02 / 台北地區」、這一列表頭「應收帳款、退貨金額…調整項」、下一列金額
  //   「費用」：第一列 111、112…的欄是名稱、右邊一欄是金額
  async function readFinBook(src) {
    const X = root.XlsxStream;
    const zip = await X.openZip(src);
    const sheets = (await X.listSheets(zip)).filter((s) => zip.entries[s.path]);
    const sst = X.parseSharedStrings(zip.entries['xl/sharedStrings.xml'] ? await zip.text('xl/sharedStrings.xml') : '');
    const red = zip.entries['xl/styles.xml'] ? X.parseRedStyles(await zip.text('xl/styles.xml')) : [];
    const grid = async (sh) => {
      const G = []; let row = [];
      await X.scanSheet(zip, sh.path, { maxCol: 120, stop: false,
        onCell(col, kind, val, sty) { row[col] = { v: kind === 1 ? sst[val] : val, red: !!red[sty] }; },
        onRowEnd(r) { G[r - 1] = row; row = []; } });
      return G;
    };
    const cell = (G, r, c) => (G[r] && G[r][c] ? G[r][c].v : null);
    const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && /^-?[\d,]+(\.\d+)?$/.test(v.trim()) ? +v.replace(/,/g, '') : null));
    const str = (v) => (typeof v === 'string' ? v.trim() : '');
    const byName = (re) => sheets.find((s) => re.test(String(s.name).trim()));
    const yearRow = (G, maxR = 12) => { // 找有 2 個以上民國年的那一列
      for (let r = 0; r < Math.min(G.length, maxR); r++) {
        const ys = {}; (G[r] || []).forEach((c, i) => { if (!c) return; const m = String(c.v).trim().match(/^(\d{2,3})\s*年?$/); if (m && +m[1] >= 90 && +m[1] <= 200) ys[i] = +m[1]; });
        if (Object.keys(ys).length >= 2) return { r, ys };
      }
      return null;
    };
    const out = { pl: {}, ar: {}, exp: {}, found: [] };
    // 年報表
    const shPL = byName(/年報/);
    if (shPL) {
      const G = await grid(shPL), Y = yearRow(G);
      if (Y) {
        out.found.push(shPL.name);
        for (const [c, y] of Object.entries(Y.ys)) {
          const items = [];
          for (let r = Y.r + 1; r < G.length; r++) {
            const a = str(cell(G, r, 0)), b = str(cell(G, r, 1));
            const label = a || b; if (!label) continue;
            const cv = G[r] && G[r][+c];
            const v = cv ? num(cv.v) : null, rate = num(cell(G, r, +c + 1));
            items.push({ label, sub: !a && !!b, v, rate, est: !!(cv && cv.red && v != null) });
          }
          if (items.some((x) => x.v != null)) out.pl[y] = items;
        }
      }
    }
    // 應收帳款總表
    const shAR = byName(/應收帳款總表|應收.*總表/);
    if (shAR) {
      const G = await grid(shAR), Y = yearRow(G);
      if (Y) {
        out.found.push(shAR.name);
        const KEYS = { 應收帳款: 'ar', 退貨金額: 'ret', 補價金額: 'bu', 折率金額: 'disc', 稅金: 'tax', 其他: 'other', 實收金額: 'paid', 調整項: 'adj' };
        const ycs = Object.keys(Y.ys).map(Number);
        for (let r = Y.r + 1; r < G.length; r++) {
          for (const c of ycs) {
            if (str(cell(G, r, c)) !== '應收帳款') continue;
            let title = str(cell(G, r - 1, c));
            if (!title) for (const c2 of ycs) { const t = str(cell(G, r - 1, c2)); if (t) { title = t; break; } }
            if (!title || /^total$|合計|總計/i.test(title)) continue;
            const blk = { title };
            const m = title.match(/^\s*(\d+)\s*[\/／]\s*(.+)$/);
            blk.rep = m ? m[1] : ''; blk.region = m ? m[2].trim() : title;
            let any = false;
            for (let k = 0; k < 8; k++) { const key = KEYS[str(cell(G, r, c + k))]; if (!key) continue; const v = num(cell(G, r + 1, c + k)); blk[key] = v || 0; if (v) any = true; }
            if (any) (out.ar[Y.ys[c]] = out.ar[Y.ys[c]] || []).push(blk);
          }
        }
      }
    }
    // 費用
    const shEx = byName(/^費用/);
    if (shEx) {
      const G = await grid(shEx), Y = yearRow(G);
      if (Y) {
        out.found.push(shEx.name);
        for (const [c, y] of Object.entries(Y.ys)) {
          const L = [];
          for (let r = Y.r + 1; r < G.length; r++) { const n = str(cell(G, r, +c)), v = num(cell(G, r, +c + 1)); if (n && v != null) L.push({ name: n, amt: v }); }
          if (L.length) out.exp[y] = L;
        }
      }
    }
    out.sheets = sheets.map((s) => s.name);
    return out;
  }
  root.Ingest = { readCustBook, readFinBook, ingestXlsx, ingestFiles, readClassification, detectKind, parseDate, readRecvBook, readBuyFiles, sniffBuy, isBuyHeader };
})(typeof self !== 'undefined' ? self : globalThis);
