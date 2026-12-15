/* 樞紐分析：客戶（銷售）＋廠商（進貨）合在一起算（2026-12-15 使用者要求：樞紐分析拉到主選單、結合進貨分析的數據）。
   把 S.BE（js/buy.js）的每一筆接在銷售資料後面，做成同一份給 Engine 用：
     src：0 客戶進貨、1 客戶退貨、2 廠商進貨、3 退回廠商。
   銷售那邊的代碼（篩選存的就是代碼）完全不變，廠商那邊多出來的值接在清單後面。原始資料不動、也不另外存檔。
   區域、業務員、客戶只有銷售資料有；廠商只有進貨資料有。用到這些分組或篩選時，另一邊的數字沒有意義，顯示「—」，不拿全部的數字來湊。 */
(function (root) {
  const SRC = ['客戶進貨', '客戶退貨', '廠商進貨', '退回廠商'];
  const SALE_ONLY = new Set(['region', 'rep', 'ck', 'cust', 'cname']);
  const BUY_ONLY = new Set(['vend']);

  function build(E, BE) {
    const a = E.ds, n0 = a.n, m = BE ? BE.n : 0, n = n0 + m;
    if (!m) return E;
    const D = root.Dataset, c = BE.c;
    const ds = { ...a, n, str: {}, num: {}, src: new Uint8Array(n), srcNames: SRC, hasBuy: true, n0, canon: {} };
    ds.src.set(a.src);
    for (let i = 0; i < m; i++) ds.src[n0 + i] = BE.src[i] ? 3 : 2;
    // 文字欄位：銷售的清單在前面（代碼不變），廠商的值找得到就用同一個、找不到接在後面。separate：不和銷售的混在一起（單號是兩套號碼）
    const join = (key, get, { separate = false } = {}) => {
      const s = a.str[key], dict = s.dict.slice(), codes = new Int32Array(n), map = new Map();
      codes.set(s.codes);
      if (!separate) {
        const same = dict.map((x, i) => { if (!map.has(x)) map.set(x, i); return map.get(x); });
        if (map.size < dict.length) { ds.canon[key] = same; for (let i = 0; i < n0; i++) codes[i] = same[codes[i]]; } // 同一個名稱有兩個代碼（類別 3 和 03）→ 用同一個
      }
      for (let i = 0; i < m; i++) {
        const v = String(get(i) ?? ''); let k = map.get(v);
        if (k === undefined) { k = dict.length; dict.push(v); map.set(v, k); }
        codes[n0 + i] = k;
      }
      ds.str[key] = { ...s, dict, codes };
      if (s.rank) ds.str[key].rank = dict.map((x, i) => (i < s.dict.length ? s.rank[i] : D.sizeRank(x)));
    };
    join('ord', (i) => c.ord[i], { separate: true });
    join('sku', (i) => c.sku[i]); join('color', (i) => c.color[i]); join('unit', (i) => c.unit[i]);
    join('cat', (i) => BE.cat[i]); join('big', (i) => BE.big[i]); join('style', (i) => BE.style[i]); join('size', (i) => BE.size[i]);
    join('sku2', (i) => D.simplify(String(c.sku[i] ?? '')));
    for (const k of SALE_ONLY) join(k, () => '', { separate: true });
    // 廠商：銷售那邊是空的
    const vd = [''], vm = new Map(), vc = new Int32Array(n);
    for (let i = 0; i < m; i++) { const v = BE.vendLabel(c.vend[i]); let k = vm.get(v); if (k === undefined) { k = vd.length; vd.push(v); vm.set(v, k); } vc[n0 + i] = k; }
    ds.str.vend = { dict: vd, codes: vc };
    // 數字欄位：照原本的，不進位。售價、毛利只有銷售有（NaN = 沒有）
    const num = (key, get) => { const s = a.num[key], o = new Float64Array(n); if (s) o.set(s); for (let i = 0; i < m; i++) o[n0 + i] = get(i); ds.num[key] = o; };
    num('cost', (i) => c.cost[i]); num('qty', (i) => c.qty[i]); num('unitn', (i) => +c.unitn[i]); num('amt', (i) => c.amt[i]); num('date', (i) => c.date[i] || 0);
    num('ym', (i) => BE.ym[i]); num('sold', (i) => BE.pcs[i]);
    for (const k of ['price', 'profit', 'costFix']) num(k, () => NaN);
    for (const k of ['costFixHow', 'costFixYm']) num(k, () => -1);
    return new root.Engine(ds);
  }

  // 這一組設定用得到哪幾種資料。dims：分組＋橫向＋篩選用到的欄位；measures：null = 看明細（不管數值）
  function scope({ src, dims, measures, hasBuy, isBuy }) {
    const saleDim = dims.find((k) => SALE_ONLY.has(k)), buyDim = dims.find((k) => BUY_ONLY.has(k));
    const set = [1, 1, 1, 1];
    const only = { cust: [0, 1], sales: [0], returns: [1], buy: [2, 3], buyIn: [2], buyBk: [3] }[src];
    if (only) for (let s = 0; s < 4; s++) if (!only.includes(s)) set[s] = 0;
    if (!hasBuy || saleDim) set[2] = set[3] = 0;
    if (buyDim) set[0] = set[1] = 0;
    const sale = !!(set[0] || set[1]), buy = !!(set[2] || set[3]);
    const na = new Set();
    if (measures) {
      for (const k of measures) { const t = isBuy(k); if (t === 'both' ? !(set[0] && set[1] && set[2] && set[3]) : t ? !buy : !sale) na.add(k); }
      const live = measures.filter((k) => !na.has(k)).map(isBuy);
      if (!live.some((t) => t === 'both' || !t)) set[0] = set[1] = 0; // 沒有選到那一邊的數值，就不要列出只有那一邊才有的項目
      if (!live.some((t) => t)) set[2] = set[3] = 0;
    }
    return { set, na, saleDim, buyDim };
  }
  root.XPivot = { build, scope, SRC, SALE_ONLY, BUY_ONLY };
})(window);
