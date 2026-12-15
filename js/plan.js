/* 規劃中的功能（2026-11-26 使用者要求）：主選單右邊的小方塊，個別點開是一頁，裡面先放好預定的細項。
   庫存系統（綠）、薪資打卡系統（橘）、全球化版圖計畫（水色）、研發研究專區（紫）、廣告行銷策畫（粉）。
   每一個是自己的功能（S.app = 頁面 id），側欄跟主選單一樣只有主選單和設定，顏色用各自的顏色（--pa）。
   細項只是規劃（說明這一項要做什麼、需要什麼資料），沒有存任何資料；有些可以先連到現有的頁面看。 */
(function (root) {
  const I = { // 圖示（24×24）
    inv: '<path d="M12 2.5 21 7v10l-9 4.5L3 17V7z" opacity=".35"/><path d="M12 2.5 21 7l-9 4.5L3 7zM12 11.5V21.5L3 17V7zM12 11.5V21.5l9-4.5V7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M7.5 4.8 16.5 9.3v3.2" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    hr: '<path d="M8.6 10.6 12.6 3.1c.5-1 1.8-1.3 2.6-.5.6.6.8 1.4.6 2.2l-.9 4h5.5c1.5 0 2.6 1.5 2.3 3l-1.5 7.3c-.3 1.4-1.4 2.3-2.8 2.3H8.6z"/><rect x="1" y="10" width="6.6" height="12.2" rx="1.2"/><circle cx="4.3" cy="16.1" r="2.9" fill="var(--pa, #F08C2E)" stroke="currentColor" stroke-width="1.1"/><path d="M4.3 14.4v1.9l1.2.8" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>', // 比讚的手＋手錶（2026-11-27 使用者選 A）
    glb: '<circle cx="12" cy="12" r="9.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M2.6 12h18.8M12 2.4c2.8 2.7 4.2 6 4.2 9.6s-1.4 6.9-4.2 9.6M12 2.4C9.2 5.1 7.8 8.4 7.8 12s1.4 6.9 4.2 9.6" fill="none" stroke="currentColor" stroke-width="1.5"/>',
    lab: '<path d="M8.6 2.6h6.8v2h-1.2v4.6l5.6 9.3a1.8 1.8 0 0 1-1.5 2.8H5.7a1.8 1.8 0 0 1-1.5-2.8l5.6-9.3V4.6H8.6z"/><path d="M8.9 13.4h6.2l3.5 5.8a.8.8 0 0 1-.7 1.2H6.1a.8.8 0 0 1-.7-1.2z" fill="var(--plan-liquid, rgba(0,0,0,.28))"/>',
    mkt: '<path d="M7.6 2.6 12 6.6l4.4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><rect x="1.4" y="6.8" width="21.2" height="13.4" rx="2"/><rect x="3.4" y="8.8" width="13.4" height="9.4" rx="1.4" fill="var(--plan-screen, rgba(0,0,0,.25))"/><circle cx="19.7" cy="11.2" r="1.1" fill="var(--plan-screen, rgba(0,0,0,.25))"/><circle cx="19.7" cy="15" r="1.1" fill="var(--plan-screen, rgba(0,0,0,.25))"/>',
  };
  // link：可以先到現有頁面看的（view id、按鈕字）
  I.crm = '<circle cx="9" cy="7.5" r="3.6"/><path d="M2.4 20.2c0-3.9 3-6.6 6.6-6.6s6.6 2.7 6.6 6.6z"/><path d="M16.2 4.6a3.3 3.3 0 0 1 0 6.3M18.4 13.9c2 .9 3.3 3 3.3 5.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
  I.fin = '<path d="M5 2.5h10.5L20 7v14.5H5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M15 2.8V7.4h4.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 18.5v-4h2.2v4zm3.9 0V10h2.2v8.5zm3.9 0v-6h2.2v6z"/>';
  I.pivot = '<rect x="2.6" y="2.6" width="18.8" height="18.8" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.4 3.4h17.2v4.4H3.4zM3.4 7.8h4.4v12.8H3.4z" opacity=".55"/><path d="M7.8 3v18M3 7.8h18" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M11 17.8h3.6a3 3 0 0 0 3-3V11M15.6 12.8l2-2 2 2M12.8 15.8l-2 2 2 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
  const APPS = [
    { id: 'inv', live: true, name: '庫存系統', short: '庫存', color: '#2F9E5B', deep: '#1d6b3c', desc: '每個款號、尺寸、顏色現在還有多少，什麼時候該補貨、哪些放太久。',
      pages: [['inv', '即時庫存', '庫存'], ['invFlow', '進銷存', '進銷存'], ['invLow', '補貨提醒', '補貨'], ['invIdle', '多久沒動', '沒動'], ['invAge', '先進先出庫齡', '庫齡'], ['invCount', '盤點', '盤點'], ['invSet', '交貨天數', '交貨'], ['invIdea', '建議', '建議']],
      ideaDesc: '已經做好的在左邊；下面是還可以再加的項目。', items: [
      { t: '斷碼提醒', d: '同一款某些尺寸、顏色賣完了，但其他還有很多，客人想買買不到。列出「斷碼」的款號，看要補哪個尺寸，或乾脆出清。', need: '現有的庫存和銷售資料就可以做。', link: ['invLow', '先看補貨提醒'] },
      { t: '季節備貨建議', d: '內衣有淡旺季：用去年同期每個款號賣了多少，提早一個交貨期提醒要先叫多少貨。', need: '至少一年的銷售資料（已有）＋每家工廠的交貨天數。' },
      { t: '庫存週轉天數', d: '每個款號、每個大類的庫存平均要幾天才賣得完，越久代表錢壓在倉庫越久。', need: '庫存要準（盤點過的款號越多越準）。', link: ['inv', '先看即時庫存'] },
      { t: '出清與降價名單', d: '把「很久沒動」「只剩少數客戶在叫」的款號列成名單，建議降價多少、給哪幾位客戶。', need: '現有資料；降價規則要你們決定。', link: ['invIdle', '先看多久沒動'] },
      { t: '輪流盤點排程', d: '不用一次全盤：賣最多的款號每月盤、普通的每季盤、很少動的每年盤，每週列出這週要盤哪幾款。', need: '每週大約能盤幾款。', link: ['invCount', '到盤點'] },
      { t: '條碼盤點', d: '用手機相機掃商品條碼，數量自動加 1，盤點更快、不會打錯款號。', need: '商品要有條碼（貼標或吊牌上）。' },
      { t: '瑕疵、報廢、樣品出庫', d: '不是賣掉、也不是退回工廠，但從倉庫拿走的貨（瑕疵報廢、送樣品、員工購買），登記後庫存才會準。', need: '每次拿貨時登記：款號、尺寸、顏色、件數、原因。' },
      { t: '客戶訂了還沒出的貨（預留）', d: '客人已經下單但還沒出貨的，先從可以賣的庫存扣掉，避免同一批貨答應兩個客人。', need: '訂單資料（目前系統匯出的是已出貨的單）。' },
      { t: '多倉與調撥', d: '目前一個倉不用。以後有第二個倉、門市或寄賣點，再分開算各自的庫存和調撥。', need: '倉庫清單、調撥單。' },
    ] },
    { id: 'crm', live: true, name: '客戶管理', short: '客戶', color: '#C9B3E3', deep: '#8A6BB8', desc: '每位客戶的基本資料、可以欠多少錢（信用額度），和之後還可以做的客戶管理項目。',
      pages: [['crm', '客戶基本資料', '客戶'], ['credit', '信用額度', '額度'], ['crmIdea', '建議', '建議']],
      ideaDesc: '已經做好的在左邊；下面是還可以再加的項目。', items: [
      { t: '拜訪與聯絡紀錄', d: '業務每次拜訪、打電話聊了什麼、客人反應、下次什麼時候再去；主管看得到每位業務多久沒去看哪些客人。', need: '業務用手機在客戶資料卡登記（日期、內容、下次拜訪日）。', link: ['crm', '先看客戶基本資料'] },
      { t: '客戶分級（A／B／C）', d: '依近 12 個月的業績、毛利、付款快慢、退貨率自動分級，給不同的折讓和服務；升級、降級的客戶列出來。', need: '現有銷售資料＋收款登記（付款快慢）；分級標準要你們決定。' },
      { t: '新客戶追蹤', d: '第一次買的客戶，第 1、3 個月提醒業務回訪，看有沒有第二次、第三次叫貨。', need: '現有銷售資料就可以做。' },
      { t: '付款習慣', d: '每位客戶平均晚幾天付款、開幾天的支票、有沒有跳票，搭配信用額度看風險。', need: '收款登記要有收款日期、支票到期日（支票到期日已有）。', link: ['credit', '先看信用額度'] },
      { t: '退貨原因分析', d: '退貨分成瑕疵、尺寸不合、賣不掉、換季，看哪些客戶、哪些款號退最多、為什麼。', need: '退貨時記錄原因（系統的退貨單如果有原因欄位，匯出時一起帶）。' },
      { t: '專屬條件與合約', d: '每位客戶的特殊折讓、專屬價格、獨家區域、退貨規定、合約到期日，到期前提醒。', need: '目前各客戶談好的條件。' },
      { t: '業務交接', d: '客戶換業務時，把歷史業績、拜訪紀錄、欠款、特殊條件一起交接，交接日後的業績算新業務。', need: '業務交接名單（總表更新工具已經有「業務交接.csv」）。' },
      { t: '活動名單', d: '依地區、類型、買過哪些款號挑出客戶名單，發新品或促銷訊息。', need: '客戶的 LINE 或手機（在客戶資料卡填）。' },
      { t: '客訴紀錄', d: '客人反映的問題、怎麼處理、多久解決，同一個問題重複發生時提醒。', need: '每次客訴登記。' },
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
  // 年度三大報表（銀色）放在系統目標下面，再下面是樞紐分析（玫瑰金）（2026-12-15 使用者要求的順序）
  APPS.push(
    { id: 'fin', live: true, silver: true, name: '年度三大報表', short: '報表', color: '#A7B0BB', deep: '#5D6672', desc: '每年的損益表（營業收入、成本、毛利、費用、淨利），以及應收帳款總表、費用明細；資產負債表、現金流量表還需要的資料。',
      pages: [['fin', '損益表', '損益'], ['finAR', '應收帳款總表', '應收'], ['finExp', '費用明細', '費用'], ['finBS', '資產負債表', '資產'], ['finCF', '現金流量表', '現金'], ['finIdea', '建議', '建議']],
      ideaDesc: '讓報表公正、每年可以比較的建議；已經做好的在左邊。', items: [
      { t: '稅金不算營業收入，也不算費用（已照做）', d: '應收帳款裡的稅金是幫政府代收的營業稅（5%），之後要繳給國稅局（扣掉進貨時付的稅）。放進損益表會讓收入看起來比較多，建議放在資產負債表的「應付營業稅」，損益表不放。', need: '每期 401 報表的銷項、進項稅額（會計師那邊有）。' },
      { t: '「其他（尾數）」併入銷貨折讓（已照做）', d: '尾數是收款時讓給客人的零頭，本質上就是折讓，金額小，建議和折率、補價一起算進銷貨折讓，前後年一致就好。', need: '不用新資料。' },
      { t: '調整項不放損益表（已照做）', d: '不足、保留、溢入、前先入這些是「什麼時候收到錢」的差異，不是賺或賠；放在應收帳款的餘額裡。只有確定收不回來的（客人倒了、談判減收）才轉成「呆帳損失」費用。', need: '每年確定收不回來的金額和原因。' },
      { t: '營業成本用實際資料，不用固定比率', d: '用 77.99% 這種固定比率，每年的毛利率就只是假設，看不出真的變好或變壞。網站的銷售資料每一筆都有成本，可以算出每年實際的成本率；更準的做法是「期初存貨＋進貨－期末存貨」，需要年底盤點。', need: '銷售資料（已有）；更準的話要每年年底的存貨金額。', link: ['fin', '看損益表的成本率對照'] },
      { t: '退貨能再賣的比例（目前推估 8 成）', d: '退貨成本 = 成本率 × 退貨 × 能再賣的比例，比例可以在損益表下面改。以後如果退貨時記下「能不能再賣」，就能用實際比例，也看得出壞掉的損失有多大（另外記「存貨損失」）。', need: '退貨時記錄能不能再賣（不記就繼續用推估的比例，並標紅）。' },
      { t: '推估的數字一定要標出來（已照做）', d: '紅字推估的數字（成本、薪資）在報表上一樣標紅，並寫推估方法；同一個項目每年用同一種方法，改方法時寫下來，避免比較時誤以為真的變好或變壞。', need: '不用新資料（網站會照 Excel 的紅字標）。' },
      { t: '費用要補齊、分清楚', d: '110～112 年沒有費用紀錄，那幾年就不要算淨利（網站會顯示「費用未記錄」），不要用 0 代替。另外常漏掉的：勞健保、退休金、折舊（車子、房子、設備）、利息、營業外收入（利息、租金收入）、所得稅。', need: '會計師做的帳、薪資表、固定資產清單。' },
      { t: '營業收入用銷售資料對帳', d: '應收帳款總表的營業收入，應該和網站銷售資料的銷貨金額差不多；差太多代表有漏登或重複。網站會把兩個數字並排，差異超過 1% 標出來。', need: '不用新資料。', link: ['fin', '看損益表的對照'] },
    ] },
    { id: 'pivot', live: true, rose: true, name: '樞紐分析', short: '樞紐', color: '#C98B7B', deep: '#8F4B3E', desc: '客戶的銷售和廠商的進貨放在一起，自己選分組、數值、篩選，點進去看得到原始單。',
      pages: [['pivot', '樞紐分析', '樞紐'], ['pivotIdea', '建議', '建議']],
      ideaDesc: '已經做好的在左邊；下面是還可以再加的項目。', items: [
      { t: '把常看的組合存成自己的範本', d: '調好分組、數值、篩選後取個名字存起來，下次按一下就出來，不用重新選。', need: '不用新資料。', link: ['pivot', '先看現有的範本'] },
      { t: '依廠商看賣得好不好', d: '現在銷售資料沒有記是哪家廠商的貨。可以用「這個款號主要跟哪家進」來推估，看每家工廠的貨賣多少、毛利多少、退貨多少。', need: '現有資料就可以推估；同一款跟好幾家進的要怎麼分，需要你們決定。', link: ['buyP', '先看每個款號的廠商'] },
      { t: '把目前庫存也放進來', d: '款號旁邊直接看到現在還剩多少、還能賣幾天，和進多少、賣多少放在同一張表。', need: '庫存要準（盤點過的款號越多越準）。', link: ['inv', '先看即時庫存'] },
      { t: '把折讓、補價算進毛利', d: '現在的毛利只扣商品成本。把收款登記的折讓、補價分到每位客戶，就能看每位客戶真正賺多少。', need: '收款登記要登記完整。', link: ['recvA', '先看應收分析'] },
      { t: '匯出成 Excel 檔', d: '現在匯出的是 CSV。可以改成排好格式的 Excel（標題、千分位、合計列）。', need: '不用新資料。' },
    ] },
  );
  // 每個功能左邊欄位的頁面：[頁面 id, 名稱, 手機上的短名稱]；規劃中的只有「建議」（2026-11-27 使用者要求）
  APPS.forEach((a) => { if (!a.pages) a.pages = [[a.id, a.gold ? '目標重點' : '建議', a.gold ? '目標' : '建議']]; a.idea = a.pages[a.pages.length - 1][0]; });
  const BY = Object.fromEntries(APPS.map((a) => [a.id, a]));
  const OF = {}; APPS.forEach((a) => a.pages.forEach(([v]) => { OF[v] = a; }));
  const PIC = { 樞紐分析: '<path d="M3 3h18v4H3zm0 6h5v12H3zm7 0h11v12H10z"/>', 建議: '<path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2zM9 19h6v1.6a1.4 1.4 0 0 1-1.4 1.4h-3.2A1.4 1.4 0 0 1 9 20.6z"/>', 目標重點: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="1.8"/>',
    即時庫存: '<path d="M12 2.5 21 7v10l-9 4.5L3 17V7z"/>', 進銷存: '<path d="M3 4h18v4H3zm0 6h18v4H3zm0 6h18v4H3z"/>', 補貨提醒: '<path d="M12 2a6 6 0 0 0-6 6v5l-2 3v1h16v-1l-2-3V8a6 6 0 0 0-6-6zm-2 17a2 2 0 0 0 4 0z"/>',
    多久沒動: '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 5v5.6l4 2.4-1 1.7-5-3V7z"/>', 先進先出庫齡: '<path d="M3 21V10h4v11zm7 0V4h4v17zm7 0v-7h4v7z"/>', 盤點: '<path d="M8 2h8v3H8zM5 4h2v3h10V4h2v18H5zm3 8 2 2 5-5 1.4 1.4L10 16.8 6.6 13.4z"/>',
    交貨天數: '<path d="M1 5h13v10H1zm13 4h4l4 4v2h-8zM5 19.5a2 2 0 1 1 0-.1zm12 0a2 2 0 1 1 0-.1z"/>', 損益表: '<path d="M3 20h18v1.6H3zM5 11h3v8H5zm5.5-5h3v13h-3zM16 9h3v10h-3z"/>', 應收帳款總表: '<path d="M3 4h18v16H3zm2 2v3h14V6zm0 5v2h4v-2zm6 0v2h8v-2zm-6 4v2h4v-2zm6 0v2h8v-2z"/>', 費用明細: '<path d="M6 2h12v20l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4L6 22zm3 5v1.8h6V7zm0 4v1.8h6V11zm0 4v1.8h4V15z"/>',
    資產負債表: '<path d="M11 3h2v3h6l2.6 6.5A3.4 3.4 0 0 1 18.5 15a3.4 3.4 0 0 1-3.1-2.5L18 6.6V8h-5v12h4v2H7v-2h4V8H6v-1.4l2.6 5.9A3.4 3.4 0 0 1 5.5 15a3.4 3.4 0 0 1-3.1-2.5L5 6h6z"/>', 現金流量表: '<path d="M2 6h20v12H2zm2 2v8h16V8zm8 1.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z"/>', 客戶基本資料: '<path d="M3 4h18v16H3zm3 3v4h5V7zm7 1v2h5V8zm0 4v2h5v-2zm-7 3v2h12v-2z"/>', 信用額度: '<path d="M2 5h20v14H2zm2 2v2h16V7zm0 5v5h16v-5zm2 2h5v1.6H6z"/>' };
  function navHtml(id, esc) {
    const a = BY[id]; if (!a) return '';
    return `<span class="tg-label">${esc(a.name)}</span>` + a.pages.map(([v, l, sh]) => `<a href="#${v}" data-view="${v}"><svg viewBox="0 0 24 24">${PIC[l] || PIC.建議}</svg><span class="t-long">${esc(l)}</span><span class="t-short">${esc(sh || l)}</span></a>`).join('');
  }
  const ic = (id, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${I[id]}</svg>`;

  // 主選單右邊的小方塊
  function miniTiles(esc) {
    return APPS.map((a) => `<a class="mini-app${a.gold ? ' gold' : a.silver ? ' silver' : a.rose ? ' rose' : ''}" href="#${a.id}" data-go="${a.id}" style="--pa:${a.color};--pa-deep:${a.deep}"><span class="mini-ic">${ic(a.id)}</span><span class="mini-t"><b><span class="mt-l">${esc(a.name)}</span><span class="mt-s">${esc(a.short)}</span></b><small>${a.gold ? '公司藍圖' : a.live ? '已啟用' : '規劃中'}</small></span></a>`).join('');
  }
  function render(view, X) {
    const a = OF[view]; if (!a) return;
    const el = X.$('#view-' + view);
    el.style.setProperty('--pa', a.color); el.style.setProperty('--pa-deep', a.deep);
    const open = X.S.planOpen || (X.S.planOpen = {});
    if (a.groups) { // 系統目標：分 ERP、KM、CRM、WMS、建議順序幾塊
      el.innerHTML = `<div class="view-head plan-head"><span class="plan-ic gold">${ic(a.id)}</span><div><h1>${X.esc(a.name)} <span class="plan-tag">公司藍圖</span></h1><p class="sub">${X.esc(a.desc)}</p></div></div>
        ${a.groups.map((g) => `<div class="panel goal-panel"><div class="panel-head"><h2>${X.esc(g.t)}</h2><span class="muted">${g.items.length} 項</span></div>
          <div class="goal-list">${g.items.map(([t, d]) => `<div class="goal-item"><b>${X.esc(t)}</b><span>${X.esc(d)}</span></div>`).join('')}</div></div>`).join('')}`;
      el.onclick = null; return;
    }
    el.innerHTML = `<div class="view-head plan-head"><span class="plan-ic${a.silver ? " silver" : a.rose ? " rose" : ""}">${ic(a.id)}</span><div><h1>${X.esc(a.live ? a.name + '・建議' : a.name)} <span class="plan-tag">${a.live ? '還可以再加' : '規劃中'}</span></h1><p class="sub">${X.esc(a.ideaDesc || a.desc)}</p></div></div>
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
  root.Plans = { APPS, VIEWS: Object.keys(OF), BY, OF, appOf: (v) => (OF[v] ? OF[v].id : null), navHtml, miniTiles, render, icon: ic };
})(window);
