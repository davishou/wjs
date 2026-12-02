// 背景執行緒：讀取 Excel 並轉成資料集，不會卡住畫面。
// 2026-12-02：網址後面的 ?t= 讓瀏覽器拿最新版（不然可能用到舊的暫存，新功能沒反應）
importScripts(...['office-crypto.js', 'xlsx-stream.js', 'dbf.js', 'ingest.js', 'dataset.js'].map((f) => f + self.location.search));

let last = 0;
function report(s) {
  const now = Date.now();
  if (now - last > 150) { last = now; self.postMessage({ type: 'progress', ...s }); }
}

// 讀取一個或多個檔案（Excel 或 DBF）。有開啟密碼的 Excel：在記憶體內解密，不寫入任何檔案；用完立刻清空
// 檔案也可以是 { name, bytes: Uint8Array }（從原始檔備份還原，只在記憶體裡）
async function readExcel(fileOrFiles, password, opts) {
  const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles];
  const sources = [], plains = [];
  try {
    for (const file of files) {
      if (file.bytes instanceof Uint8Array) { sources.push({ src: file.bytes, name: file.name, dbf: self.Dbf.isDbf(file.bytes.subarray(0, 8), file.name) }); continue; }
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      if (self.OfficeCrypto.isCfb(head)) {
        const plain = await self.OfficeCrypto.decryptXlsx(new Uint8Array(await file.arrayBuffer()), password, report);
        plains.push(plain); sources.push({ src: plain, name: file.name, dbf: false });
      } else sources.push({ src: file, name: file.name, dbf: self.Dbf.isDbf(head, file.name) });
    }
    const dec = plains.length ? (s) => report({ ...s, pct: 0.2 + 0.8 * (s.pct || 0) }) : report;
    return await self.Ingest.ingestFiles(sources, dec, opts);
  } finally { plains.forEach((p) => p.fill(0)); }
}

// 不是總表時，試著當作商品類別代碼表讀；是總表就回傳 null
async function readOther(file, password) {
  let src = file, plain = null;
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (self.Dbf.isDbf(head, file.name)) return null; // DBF 一定是原始資料
  if (self.OfficeCrypto.isCfb(head)) { plain = await self.OfficeCrypto.decryptXlsx(new Uint8Array(await file.arrayBuffer()), password, report); src = plain; }
  try {
    if ((await self.Ingest.detectKind(src)) === 'master') return null;
    const cls = await self.Ingest.readClassification(src);
    if (!cls) throw new Error('這個 Excel 不是總表（沒有「原始進貨表」），也不是商品類別代碼表（找不到「代碼」和「大類」欄）。');
    cls.file = file.name;
    return cls;
  } finally { if (plain) plain.fill(0); }
}

self.onmessage = async (e) => {
  const { type, password } = e.data;
  const file = e.data.file || (e.data.files && e.data.files[0]);
  try {
    if (type === 'ingest') {
      const files = e.data.files || [file];
      // 只選一個 Excel 時，先看是不是商品類別代碼表（使用者可能把分類表拖進同一個地方）
      if (files.length === 1) {
        const cls = await readOther(file, password);
        if (cls) { self.postMessage({ type: 'done', classification: cls }); return; }
      }
      const raw = await readExcel(files, password);
      self.postMessage({ type: 'progress', stage: '整理資料', pct: 1, rows: raw.n });
      const buf = self.Dataset.serialize(raw);
      self.postMessage({ type: 'done', buf, ms: raw.parseMs, info: { dated: raw.dated, nSales: raw.nSales, nReturns: raw.nReturns, warning: raw.warning || '' } }, [buf]);
    } else if (type === 'classify') {
      const cls = await readOther(file, password);
      if (!cls) throw new Error('這是總表，不是商品類別代碼表。總表請拖到上面的「更新資料」。');
      self.postMessage({ type: 'done', classification: cls });
    } else if (type === 'finBook') {
      // 年報 Excel（年報表、應收帳款總表、費用）；可以有開啟密碼
      let src = file, plain = null;
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      try {
        if (self.OfficeCrypto.isCfb(head)) { plain = await self.OfficeCrypto.decryptXlsx(new Uint8Array(await file.arrayBuffer()), password, report); src = plain; }
        self.postMessage({ type: 'done', fin: await self.Ingest.readFinBook(src) });
      } finally { if (plain) plain.fill(0); }
    } else if (type === 'custBook') {
      // 客戶基本資料 Excel（可以有開啟密碼；在記憶體內解密，讀完清空）
      let src = file, plain = null;
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      try {
        if (self.OfficeCrypto.isCfb(head)) { plain = await self.OfficeCrypto.decryptXlsx(new Uint8Array(await file.arrayBuffer()), password, report); src = plain; }
        self.postMessage({ type: 'done', cust: await self.Ingest.readCustBook(src) });
      } finally { if (plain) plain.fill(0); }
    } else if (type === 'recvBook') {
      // 客戶應收帳款明細表（可以有開啟密碼；在記憶體內解密，讀完清空）
      let src = file, plain = null;
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      try {
        if (self.OfficeCrypto.isCfb(head)) { plain = await self.OfficeCrypto.decryptXlsx(new Uint8Array(await file.arrayBuffer()), password, report); src = plain; }
        const res = await self.Ingest.readRecvBook(src);
        self.postMessage({ type: 'done', recv: res });
      } finally { if (plain) plain.fill(0); }
    } else if (type === 'readAdd') {
      // 加入系統原始資料：只讀檔，合併在畫面這邊做（要先讓使用者確認）
      const add = await readExcel(e.data.files, password, { allowNoSales: true });
      const buf = self.Dataset.serialize(add);
      self.postMessage({ type: 'done', buf, info: { dated: add.dated, nSales: add.nSales, nReturns: add.nReturns, warning: add.warning || '' } }, [buf]);
    } else if (type === 'buySniff') {
      // 每個檔案是不是廠商進退貨（JMSINC／JMSIBK）
      const kinds = [];
      for (const f of e.data.files) {
        const bytes = f.bytes instanceof Uint8Array ? f.bytes : null;
        const head = bytes ? bytes.subarray(0, 8) : new Uint8Array(await f.slice(0, 8).arrayBuffer());
        const src = bytes || f;
        try { kinds.push(await self.Ingest.sniffBuy({ src, name: f.name, dbf: self.Dbf.isDbf(head, f.name), encrypted: self.OfficeCrypto.isCfb(head) })); } catch (er) { kinds.push('sales'); }
      }
      self.postMessage({ type: 'done', kinds });
    } else if (type === 'buyRead') {
      // 讀廠商進退貨（可以有開啟密碼的 Excel；在記憶體內解密，讀完清空）
      const sources = [], plains = [];
      try {
        for (const f of e.data.files) {
          if (f.bytes instanceof Uint8Array) { sources.push({ src: f.bytes, name: f.name, dbf: self.Dbf.isDbf(f.bytes.subarray(0, 8), f.name) }); continue; }
          const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
          if (self.OfficeCrypto.isCfb(head)) {
            const plain = await self.OfficeCrypto.decryptXlsx(new Uint8Array(await f.arrayBuffer()), password, report);
            plains.push(plain); sources.push({ src: plain, name: f.name, dbf: false });
          } else sources.push({ src: f, name: f.name, dbf: self.Dbf.isDbf(head, f.name) });
        }
        const buy = await self.Ingest.readBuyFiles(sources, report);
        self.postMessage({ type: 'done', buy });
      } finally { plains.forEach((p) => p.fill(0)); }
    } else if (type === 'pack') {
      const raw = self.Dataset.deserialize(e.data.buf);
      const pack = await self.Dataset.makePack(raw, password);
      self.postMessage({ type: 'packed', pack }, [pack]);
    } else if (type === 'unpack') {
      const raw = await self.Dataset.openPack(e.data.buf, password);
      const buf = self.Dataset.serialize(raw);
      self.postMessage({ type: 'done', buf }, [buf]);
    } else {
      throw new Error('網站剛更新，請重新整理頁面（或關掉再打開）後再試一次');
    }
  } catch (err) {
    self.postMessage({ type: 'error', code: err && err.code, message: err && err.message ? err.message : String(err) });
  }
};
