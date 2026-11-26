/* 規劃中的功能（2026-11-26 使用者要求）：主選單右邊的小方塊，個別點開是一頁，裡面先放好預定的細項。
   庫存系統（綠）、薪資打卡系統（橘）、全球化版圖計畫（水色）、研發研究專區（紫）、廣告行銷策畫（粉）。
   每一個是自己的功能（S.app = 頁面 id），側欄跟主選單一樣只有主選單和設定，顏色用各自的顏色（--pa）。
   細項只是規劃（說明這一項要做什麼、需要什麼資料），沒有存任何資料；有些可以先連到現有的頁面看。 */
(function (root) {
  const I = { // 圖示（24×24）
    inv: '<path d="M12 2.5 21 7v10l-9 4.5L3 17V7z" opacity=".35"/><path d="M12 2.5 21 7l-9 4.5L3 7zM12 11.5V21.5L3 17V7zM12 11.5V21.5l9-4.5V7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M7.5 4.8 16.5 9.3v3.2" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    hr: '<circle cx="9" cy="7.2" r="3.6"/><path d="M2.5 20c0-4 2.9-6.8 6.5-6.8 1.4 0 2.6.4 3.6 1.1A6.4 6.4 0 0 0 11 18.5c0 .5 0 1 .2 1.5z"/><circle cx="17.5" cy="17.5" r="5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M17.5 14.9v2.8l1.9 1.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
    glb: '<circle cx="12" cy="12" r="9.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M2.6 12h18.8M12 2.4c2.8 2.7 4.2 6 4.2 9.6s-1.4 6.9-4.2 9.6M12 2.4C9.2 5.1 7.8 8.4 7.8 12s1.4 6.9 4.2 9.6" fill="none" stroke="currentColor" stroke-width="1.5"/>',
    lab: '<path d="M8.6 2.6h6.8v2h-1.2v4.6l5.6 9.3a1.8 1.8 0 0 1-1.5 2.8H5.7a1.8 1.8 0 0 1-1.5-2.8l5.6-9.3V4.6H8.6z"/><path d="M8.9 13.4h6.2l3.5 5.8a.8.8 0 0 1-.7 1.2H6.1a.8.8 0 0 1-.7-1.2z" fill="var(--plan-liquid, rgba(0,0,0,.28))"/>',
    mkt: '<path d="M7.6 2.6 12 6.6l4.4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><rect x="1.4" y="6.8" width="21.2" height="13.4" rx="2"/><rect x="3.4" y="8.8" width="13.4" height="9.4" rx="1.4" fill="var(--plan-screen, rgba(0,0,0,.25))"/><circle cx="19.7" cy="11.2" r="1.1" fill="var(--plan-screen, rgba(0,0,0,.25))"/><circle cx="19.7" cy="15" r="1.1" fill="var(--plan-screen, rgba(0,0,0,.25))"/>',
  };
  // link：可以先到現有頁面看的（view id、按鈕字）
  const APPS = [
    { id: 'inv', live: true, name: '庫存系統', short: '庫存', color: '#2F9E5B', deep: '#1d6b3c', desc: '每個款號、尺寸、顏色現在還有多少，什麼時候該補貨、哪些放太久。', items: [
      { t: '即時庫存', d: '依款號 × 尺寸 × 顏色看現在的庫存件數、庫存金額（用進貨成本算）。', need: '期初庫存（盤點一次）＋之後每天的進貨、出貨、退貨。', link: ['buyP', '先看進貨 − 賣出（粗估）'] },
      { t: '進銷存對照', d: '每月進了多少、賣了多少、退了多少、剩多少，一張表對起來。', need: '進貨分析、銷售分析現有的資料就夠做粗估；要準確需要期初庫存。', link: ['buyP', '去進貨分析的商品頁'] },
      { t: '安全庫存與補貨提醒', d: '依最近幾個月的賣出速度，算出每個款號還能賣幾天，快沒貨時提醒下單。', need: '即時庫存、每個款號的叫貨天數（工廠交期）。' },
      { t: '庫齡與滯銷', d: '庫存放多久了、哪些超過半年沒動，建議促銷或出清。', need: '每批進貨日期（已有）＋即時庫存。', link: ['dashboard', '先看提醒裡的滯銷商品'] },
      { t: '盤點作業', d: '用手機掃條碼或輸入數量盤點，盤完自動列出帳上和實際的差異。', need: '商品條碼（或商品代號）、倉庫位置。' },
      { t: '多倉與調撥', d: '公司倉、門市、寄賣點各有多少，倉庫之間的調撥紀錄。', need: '倉庫清單、調撥單。' },
    ] },
    { id: 'hr', name: '薪資打卡系統', short: '薪資打卡', color: '#F08C2E', deep: '#b35f10', desc: '上下班打卡、請假加班、排班，到月底自動算薪資和業務獎金。', items: [
      { t: '上下班打卡', d: '用手機打卡（限公司 Wi-Fi 或定位範圍內），忘記打卡可以補登、主管核准。', need: '員工名單、上班地點、班別時間。' },
      { t: '請假與加班', d: '線上申請特休、病假、事假、加班，主管核准後自動進薪資；特休剩幾天一看就知道。', need: '假別規則（依勞基法）、核准流程。' },
      { t: '排班表', d: '門市或倉庫輪班的排班表，看得到誰哪天上班、人力夠不夠。', need: '班別、每天需要的人數。' },
      { t: '薪資計算', d: '底薪、加班費、全勤、伙食津貼，扣勞健保、勞退、所得稅，算出實領。', need: '每人的薪資結構、勞健保投保級距。' },
      { t: '業務獎金', d: '直接用銷售分析裡每位業務的業績、回款算獎金，不用另外抄數字。', need: '獎金規則（例如業績 × 比例、達標加碼、扣退貨）。', link: ['reps', '先看各業務的業績'] },
      { t: '薪資單與年度報表', d: '每人一張薪資單（加密給本人看）、扣繳憑單、年度人事成本。', need: '以上全部。' },
    ] },
    { id: 'glb', name: '全球化版圖計畫', short: '全球化', color: '#1FB8CF', deep: '#0e7f91', desc: '把海外市場、跨境通路、代理商畫在一張地圖上，一步一步往外走。', items: [
      { t: '市場地圖', d: '世界地圖上標出已經有銷售、正在談、想進的國家，點進去看那個市場的狀況。', need: '各國的銷售、代理商、潛在客戶資料。' },
      { t: '跨境電商通路', d: '各平台（例如 Shopee、Lazada、Amazon）的上架商品、銷售、費用、利潤。', need: '各平台後台匯出的訂單和費用報表。' },
      { t: '海外代理與經銷', d: '每個國家的代理商、合約期間、進貨量、應收帳款。', need: '代理商清單、合約、出貨紀錄。' },
      { t: '多幣別與匯率', d: '外幣報價、收款換算成台幣，匯差損益。', need: '每天或每月的匯率、外幣收款紀錄。' },
      { t: '法規與標示', d: '各國對內衣的成分標示、洗標、尺寸標準、認證要求，整理成檢查清單。', need: '各國法規資料（逐國整理）。' },
      { t: '物流與關稅試算', d: '寄到各國的運費、關稅、到貨天數，算出到岸成本和建議售價。', need: '物流商報價、各國關稅稅率。' },
    ] },
    { id: 'lab', name: '研發研究專區', short: '研發', color: '#7E57C2', deep: '#55338f', desc: '新品從打樣到量產的進度、布料資料庫、版型規格和試穿回饋，都放在這裡。', items: [
      { t: '新品開發進度', d: '每一款新品走到哪一步：設計 → 打樣 → 試穿 → 修改 → 量產，卡在哪裡一看就知道。', need: '新品清單、每一步的負責人和日期。' },
      { t: '布料與副料資料庫', d: '布料成分、克重、彈性、顏色、供應商、單價，選料時可以比較。', need: '布料、蕾絲、鋼圈、鬆緊帶等的規格表。' },
      { t: '版型與尺寸規格', d: '每個款號的版型、尺寸表（胸圍、下胸圍、腰圍…）、放量，量產照這份做。', need: '版師的規格表。' },
      { t: '試穿回饋與品質測試', d: '試穿者的意見、洗後縮率、色牢度等測試結果。', need: '試穿表、測試報告。' },
      { t: '成本試算', d: '用料、工資、副料加起來的成本，和建議售價、毛利率。', need: '布料單價（資料庫）、工廠報價。', link: ['products', '先看現有款號的毛利'] },
      { t: '趨勢與競品', d: '市場流行、競爭品牌的新品和價格，整理成每季的研究筆記。', need: '平常收集的資料、照片。' },
    ] },
    { id: 'mkt', name: '廣告行銷策畫', short: '行銷', color: '#EC6FA8', deep: '#b03a72', desc: '行銷活動的行事曆、廣告花了多少換回多少業績、社群內容和客戶分群。', items: [
      { t: '行銷行事曆', d: '一整年的檔期（母親節、雙 11、週年慶…）和每個活動的準備進度。', need: '活動清單、負責人。' },
      { t: '廣告投放成效', d: '每個廣告（FB、IG、Google、LINE）花多少錢、帶來多少訂單和業績（ROAS）。', need: '各廣告後台匯出的花費和成效報表。' },
      { t: '促銷活動成效', d: '活動前後、和去年同期比，業績多了多少、哪些款號賣得最好、有沒有只是提早買。', need: '活動期間（銷售資料已有）。', link: ['compare', '先用比較頁比兩段期間'] },
      { t: '社群內容規劃', d: '貼文、短影音、直播的排程和成效，素材放哪裡一目了然。', need: '社群帳號的成效報表。' },
      { t: '客戶分群與再行銷', d: '依購買頻率、金額、最近一次購買，把客戶分群，對漸漸沒來的客戶做活動。', need: '銷售分析的客戶資料（已有）。', link: ['dashboard', '先看漸漸沒來的客戶'] },
      { t: '品牌素材庫', d: '商品照、模特兒照、Logo、文案，統一存放、版本清楚。', need: '素材檔案的存放位置（雲端硬碟）。' },
    ] },
  ];
  // 系統目標（金色、金屬光澤，2026-11-26 使用者要求）：ERP、KM、CRM、WMS 還需要的項目，和建議的順序
  I.goal = '<circle cx="12" cy="12" r="9.6" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="5.8" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="2.2"/><path d="M12 12 20.5 3.5M17.6 3.2l3.2-.3-.3 3.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
  const GOAL = { id: 'goal', name: '系統目標', short: '目標', color: '#C9A227', deep: '#8A6A00', gold: true,
    desc: '公司要一步一步做到的整套系統：ERP、KM、CRM、WMS 各需要哪些項目，和建議先做哪些。',
    groups: [
      { t: 'ERP（整個公司的帳和流程）', items: [
        ['訂單管理', '客戶下單 → 確認 → 出貨 → 開發票，現在網站只看得到已經出貨的單。'],
        ['採購單', '向工廠下單、交期追蹤、到貨驗收，對上進貨分析。'],
        ['應付帳款', '欠工廠多少、何時付、支票開立（JMSINC 的 PAY、TOTBKPAY 可能就是付款紀錄，待確認）。'],
        ['發票與稅務', '電子發票、營業稅申報（401 報表）。'],
        ['總帳與損益', '每月損益表；把固定費用、折讓、補價算進去，就有真正的淨毛利。'],
        ['預算與目標', '每位業務、每區每月的目標，和實際比較。'],
        ['權限與簽核', '誰能看哪些數字（例如業務只看自己的客戶）、哪些單據要主管核准。'],
      ] },
      { t: 'KM（公司知識）', items: [
        ['作業手冊（SOP）', '出貨、退貨、收款、紅單怎麼做，新人照著做。'],
        ['商品知識庫', '每個款號的賣點、布料、尺寸建議、常見問題，業務介紹用。'],
        ['客訴與處理紀錄', '問題、原因、怎麼解決，下次查得到。'],
        ['教育訓練', '新人訓練、業務話術、產品說明的教材和測驗。'],
        ['會議紀錄與決策', '老闆們開會決定了什麼、誰負責、何時完成。'],
        ['合約與文件庫', '客戶、代理、工廠合約，到期前提醒。'],
      ] },
      { t: 'CRM（客戶關係）', items: [
        ['客戶資料卡', '聯絡人、店面地址、門市數、付款條件、信用額度、折率。'],
        ['拜訪紀錄', '業務每次去看客人聊了什麼、下次何時再去，連到「該來買還沒來的客戶」。'],
        ['信用額度與風險', '應收太多、付款變慢的客戶自動提醒（額度先用兩個月的平均銷售）。'],
        ['客戶分級', '依業績、毛利、付款狀況分 A／B／C 級，給不同折扣和服務。'],
        ['報價與樣品', '給客人的報價單、寄出的樣品追蹤。'],
        ['客訴與退貨原因', '退貨原因分類（瑕疵、滯銷、尺寸），找出問題款號。'],
        ['業務交接', '客戶換業務時，歷史紀錄一起交接（總表工具已有業務交接.csv）。'],
      ] },
      { t: 'WMS（倉庫，庫存系統以外再加）', items: [
        ['入庫驗收', '工廠到貨時點數量、抽驗品質，不合格的直接開退回廠商。'],
        ['儲位管理', '每個款號放哪一區哪一層，揀貨照位置走最短路線。'],
        ['揀貨與包裝', '依訂單產生揀貨單，掃條碼確認沒揀錯，印出貨單和物流單。'],
        ['出貨與物流追蹤', '哪家貨運、單號、客人收到了沒。'],
        ['退貨入庫', '客人退回的貨先檢查，分成可再賣、要整理、報廢。'],
        ['條碼／標籤', '商品條碼、箱標，是盤點和揀貨的基礎，建議先做。'],
        ['批號', '同一款不同批布料可能有色差，出貨盡量同批。'],
      ] },
      { t: '建議的順序', items: [
        ['1. 庫存（已啟用）', '即時庫存、進銷存、補貨提醒、庫齡與滯銷、盤點都做好了；盤點一款就準一款。'],
        ['2. CRM 信用額度（已啟用）、客戶資料卡', '信用額度在應收實收帳款裡；客戶資料卡還要聯絡人等資料。'],
        ['3. 應付帳款和損益', '需要確認進貨表的付款欄位、每月費用。'],
        ['4. 薪資打卡、WMS 條碼揀貨', '要買設備、改流程，比較大。'],
        ['隨時可以開始：KM', '先把 SOP 寫下來就有用。'],
      ] },
    ] };
  APPS.push(GOAL);
  const BY = Object.fromEntries(APPS.map((a) => [a.id, a]));
  const ic = (id, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[id]}</svg>`;

  // 主選單右邊的小方塊
  function miniTiles(esc) {
    return APPS.map((a) => `<a class="mini-app${a.gold ? ' gold' : ''}" href="#${a.id}" data-go="${a.id}" style="--pa:${a.color};--pa-deep:${a.deep}"><span class="mini-ic">${ic(a.id)}</span><span class="mini-t"><b><span class="mt-l">${esc(a.name)}</span><span class="mt-s">${esc(a.short)}</span></b><small>${a.gold ? '公司藍圖' : a.live ? '已啟用' : '規劃中'}</small></span></a>`).join('');
  }
  function render(view, X) {
    const a = BY[view]; if (!a) return;
    const el = X.$('#view-' + view);
    el.style.setProperty('--pa', a.color); el.style.setProperty('--pa-deep', a.deep);
    const open = X.S.planOpen || (X.S.planOpen = {});
    if (a.groups) { // 系統目標：分 ERP、KM、CRM、WMS、建議順序幾塊
      el.innerHTML = `<div class="view-head plan-head"><span class="plan-ic gold">${ic(a.id)}</span><div><h1>${X.esc(a.name)} <span class="plan-tag">公司藍圖</span></h1><p class="sub">${X.esc(a.desc)}</p></div></div>
        ${a.groups.map((g) => `<div class="panel goal-panel"><div class="panel-head"><h2>${X.esc(g.t)}</h2><span class="muted">${g.items.length} 項</span></div>
          <div class="goal-list">${g.items.map(([t, d]) => `<div class="goal-item"><b>${X.esc(t)}</b><span>${X.esc(d)}</span></div>`).join('')}</div></div>`).join('')}`;
      el.onclick = null; return;
    }
    el.innerHTML = `<div class="view-head plan-head"><span class="plan-ic">${ic(a.id)}</span><div><h1>${X.esc(a.name)} <span class="plan-tag">規劃中</span></h1><p class="sub">${X.esc(a.desc)}</p></div></div>
      <p class="hint">下面是先放好的細項，點一項看它要做什麼、需要哪些資料。哪一項想先做、或要加減項目，跟我說就好。</p>
      <div class="plan-grid">${a.items.map((it, i) => {
        const k = a.id + i, on = !!open[k];
        return `<div class="plan-card${on ? ' on' : ''}" data-k="${k}"><button class="plan-card-h" type="button" aria-expanded="${on}"><span class="plan-no">${i + 1}</span><b>${X.esc(it.t)}</b><span class="plan-chev">${on ? '−' : '＋'}</span></button>
          <p class="plan-d">${X.esc(it.d)}</p>
          <div class="plan-more"${on ? '' : ' hidden'}><p><span class="plan-lbl">需要的資料</span>${X.esc(it.need)}</p>
            ${it.link ? `<a class="btn" href="#${it.link[0]}" data-go="${it.link[0]}">${X.esc(it.link[1])} →</a>` : '<p class="muted">還沒開始做，現在沒有資料可以看。</p>'}</div></div>`;
      }).join('')}</div>`;
    el.onclick = (e) => {
      const g = e.target.closest('a[data-go]'); if (g) { e.preventDefault(); X.go(g.dataset.go); return; }
      const h = e.target.closest('.plan-card-h'); if (!h) return;
      const k = h.parentElement.dataset.k; open[k] = !open[k]; render(view, X);
    };
  }
  root.Plans = { APPS, VIEWS: APPS.map((a) => a.id), BY, miniTiles, render, icon: ic };
})(window);
