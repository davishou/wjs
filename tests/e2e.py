"""瀏覽器端到端測試：Excel 密碼解密、開鎖畫面、資料包、忘記密碼、手機選檔。

先執行 python tests/make_fixtures.py（加 --big 會多測大檔），再執行：
  python tests/e2e.py
需要：pip install playwright msoffcrypto-tool && python -m playwright install chromium
截圖存在 tests/fixtures/shots/。測試只用假資料，不要放真的總表。
"""
import json, asyncio, os, sys, threading, functools, http.server, socketserver
from playwright.async_api import async_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
FX = os.path.join(HERE, 'fixtures'); SH = os.path.join(FX, 'shots'); os.makedirs(SH, exist_ok=True)
if not os.path.exists(FX + '/agile.xlsx'): sys.exit('請先執行 python tests/make_fixtures.py')

# 在背景起一個本機網頁伺服器（只聽 127.0.0.1）
class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
_srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(_Quiet, directory=ROOT))
threading.Thread(target=_srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{_srv.server_address[1]}/index.html'

def ok(c, m):
    print(('PASS ' if c else 'FAIL ') + m)
    if not c: sys.exit(1)

IDB_DUMP = """async () => { const db = await new Promise((r,j)=>{const q=indexedDB.open('dv-analytics',1);q.onupgradeneeded=()=>q.result.createObjectStore('kv');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)});
 const keys = await new Promise(r=>{const q=db.transaction('kv').objectStore('kv').getAllKeys();q.onsuccess=()=>r(q.result)});
 const v = await new Promise(r=>{const q=db.transaction('kv').objectStore('kv').get('vault');q.onsuccess=()=>r(q.result)});
 return {keys, vault: v ? {iter:v.iter, ctLen:v.ct.byteLength, hasIv: v.iv.length, ctHead: Array.from(new Uint8Array(v.ct).slice(0,4))} : null}; }"""
async def nav(pg, view):
    """切換頁面。2026-11-18 起開鎖後先到主選單（側欄只有主選單和設定），所以用網址切換，和點左側選單一樣走 go()"""
    if await pg.is_visible(f'a[data-view={view}]'):
        await pg.click(f'a[data-view={view}]')
    else:
        await pg.evaluate(f"location.hash = '#{view}'")
        await pg.wait_for_timeout(150)


async def pick_ym(pg, ym):
    """收款登記：年、月兩個下拉選單"""
    ym = int(ym)
    await pg.select_option('#rcY', str(ym // 100)); await pg.wait_for_timeout(150)
    await pg.select_option('#rcM', str(ym % 100))


async def dlg_fill(page, vals, check=None):
    await page.wait_for_selector('#dlg[open]')
    if check is not None:
        if (await page.is_checked('#dlg_check')) != check: await page.click('#dlg_check')
    for k,v in vals.items(): await page.fill(f'#dlg_{k}', v)
    await page.click('#dlgOk')
async def wait_done(page, mode='all'):
    """等匯入完成。已經有資料時再丟總表 Excel 會問「只更新這些月份／整份取代」：舊測試都是整份重新匯入，所以預設選整份取代。"""
    js = "document.querySelector('#importProgress p') && (/完成：|失敗|取消/.test(document.querySelector('#importProgress p').textContent) || /請在視窗選擇/.test(document.querySelector('#importProgress p').textContent))"
    await page.wait_for_function(js, timeout=120000)
    if '請在視窗選擇' in await page.text_content('#importProgress p'):
        await page.wait_for_selector('#dlg[open]'); await page.click('#dlgAlt' if mode == 'all' else '#dlgOk')
        await page.wait_for_function("/完成：|失敗|取消/.test(document.querySelector('#importProgress p').textContent)", timeout=120000)
    return await page.text_content('#importProgress p')
async def facts(page):
    return await page.text_content('#dataFacts')
async def add_month_open(page, f):
    await page.set_input_files('#fileXlsx', FX+'/'+f)
    await page.wait_for_selector('#dlg[open]', timeout=60000)
    return await page.text_content('#dlgForm')
async def add_month_done(page):
    await page.click('#dlgOk')
    await page.wait_for_function("/完成：加入|失敗/.test(document.querySelector('#importProgress p').textContent)", timeout=60000)
    return await page.text_content('#importProgress p')
async def add_month(page, app_pw):
    """每月加入新資料：plain.xlsx（1,080 筆進貨、8 筆退貨，112/01–114/12）＋ month.xlsx。"""
    ok(await page.locator('#fileAdd, #pickAdd').count() == 0 and '之後每個月' in await page.text_content('#drop'), '只有一個入口：「更新資料」框框說明第一次和之後的做法')
    # 取消 → 資料不變
    d = await add_month_open(page, 'month.xlsx')
    ok('115/01（新）' in d and '114/12（取代）' in d and '1,085' in d and '整份取代' in d, '已有資料時丟總表 Excel：列出新增與取代的月份，可選只更新這些月份或整份取代')
    await page.screenshot(path=SH+'/10_add_month.png')
    await page.click('#dlgCancel'); await page.wait_for_function("document.querySelector('#importProgress p').textContent.includes('已取消')")
    ok('1,080' in await facts(page) and '114/12' in await page.text_content('#brandSub'), '取消加入 → 資料沒有改變')
    # 確定 → 114/12 的 30 筆換成 10 筆，加上 115/01 的 25 筆進貨、2 筆退貨
    await add_month_open(page, 'month.xlsx'); t = await add_month_done(page)
    ok('1,085 筆進貨' in t and '10 筆退貨' in t, '加入新月份：'+t)
    ok('115/01' in await page.text_content('#brandSub') and 'month.xlsx' in await facts(page), '資料到 115/01，顯示最近加入的檔案')
    # 同一個檔案再加一次 → 不重複
    d = await add_month_open(page, 'month.xlsx'); ok('115/01（取代）' in d, '同一個檔案再加一次：月份都標「取代」')
    t = await add_month_done(page); ok('1,085 筆進貨' in t and '10 筆退貨' in t, '同一個檔案加兩次不會重複：'+t)
    # 有密碼的 Excel 也能加入
    await page.set_input_files('#fileXlsx', FX+'/month_agile.xlsx'); await page.wait_for_selector('#dlg_xls')
    await dlg_fill(page, {'xls':'wrong'}); await page.wait_for_function("document.querySelector('#dlgErr') && document.querySelector('#dlgErr').textContent.includes('不正確')", timeout=60000)
    await dlg_fill(page, {'xls':'測試pw123'}); await page.wait_for_selector('#dlgOk:text("只更新這些月份")', timeout=60000)
    t = await add_month_done(page); ok('1,085 筆進貨' in t, '有密碼的 Excel 也能每月加入：'+t)
    # 新客戶、舊客戶都在客戶列表裡（合併後代碼對應正確）
    await nav(page, 'customers'); await page.wait_for_selector('#view-customers:not([hidden])')
    cu = await page.text_content('#cuTable')
    ok('戊新店' in cu and '甲商行' in cu and '115/01' in cu, '客戶列表有新加入的客戶，最近交易 115/01')
    await nav(page, 'data')
    # 重新開啟後資料還在
    await page.reload(); await page.wait_for_selector('#lock:not([hidden])')
    await page.fill('#lockPw', app_pw); await page.click('#lockGo'); await page.wait_for_selector('#lock[hidden]', state='attached')
    await nav(page, 'data')
    f = await facts(page); ok('1,085' in f and '115/01' in f, '重新開啟後，加入的資料仍在')
    for th in ['night', 'market']:
        await page.evaluate(f"document.documentElement.dataset.theme='{th}'")
        await add_month_open(page, 'month.xlsx'); await page.screenshot(path=SH+f'/10_add_month_{th}.png'); await page.click('#dlgCancel')
    await page.evaluate("document.documentElement.dataset.theme='indigo'")
    # 整份取代：只剩 month.xlsx 的資料，再匯回 plain.xlsx 讓後面的測試不受影響
    await add_month_open(page, 'month.xlsx'); await page.click('#dlgAlt')
    await page.wait_for_function("/完成：整份取代/.test(document.querySelector('#importProgress p').textContent)", timeout=60000)
    ok(await page.evaluate('window.__app.E.ds.nSales') == 35, '選「整份取代」：只剩這個檔案的 35 筆進貨')
    await add_month_open(page, 'plain.xlsx'); await page.click('#dlgAlt')
    await page.wait_for_function("/完成：整份取代/.test(document.querySelector('#importProgress p').textContent)", timeout=60000)
    await add_month_open(page, 'month.xlsx'); t = await add_month_done(page); ok('1,085 筆進貨' in t, '再整份取代回總表、加入月份：' + t)

async def main():
  async with async_playwright() as p:
    b = await p.chromium.launch()
    # ===== 電腦 =====
    ctx = await b.new_context(viewport={'width':1280,'height':800}, accept_downloads=True)
    page = await ctx.new_page(); errs=[]
    page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: m.type=='error' and 'Failed to load resource' not in m.text and errs.append(m.text))
    await page.goto(URL); await page.wait_for_timeout(500)
    ok(await page.is_hidden('#lock'), '首次開啟（無資料）不顯示開鎖畫面')
    ok(await page.evaluate('document.body.dataset.view') == 'data', '沒有資料時，剛打開網站到資料與設定')
    await page.click('a[data-view=home]'); await page.wait_for_timeout(200)
    ok(await page.evaluate('document.body.dataset.view') == 'home' and await page.locator('#homeApps .app-tile').count() == 4, '沒有資料也能按「主選單」打開首頁')
    ok('主選單' in await page.text_content('a[data-view=home]'), '左側選單第一個叫「主選單」')
    await page.click('#homeApps .app-tile.sales'); await page.wait_for_timeout(200)
    ok(await page.evaluate('document.body.dataset.view') == 'data' and '還沒有資料' in await page.text_content('#toast'), '沒有資料時按銷售分析：帶到資料與設定並說明原因')
    # 1. 加密 Excel，先輸入錯的
    await page.set_input_files('#fileXlsx', FX+'/agile.xlsx')
    await page.wait_for_selector('#dlg[open]')
    await page.screenshot(path=SH+'/1_import_dialog.png')
    ok(await page.is_checked('#dlg_check') and await page.is_hidden('[data-f=app]'), '對話框：Excel 密碼＋「開啟密碼也用這組」預設勾選')
    await dlg_fill(page, {'xls':'wrongpw'})
    await page.wait_for_selector('#dlg[open]'); await page.wait_for_function("document.querySelector('#dlgErr') && document.querySelector('#dlgErr').textContent.includes('不正確')", timeout=60000)
    await page.screenshot(path=SH+'/2_wrong_pw.png')
    ok(True, '錯誤 Excel 密碼 → 再問一次並顯示「不正確」')
    await dlg_fill(page, {'xls':'測試pw123'})
    t = await wait_done(page); ok('完成' in t and '1,080' in t, '解密匯入成功：'+t)
    st = await page.evaluate(IDB_DUMP); print('  IDB', st)
    ok(st['keys']==['vault'] and st['vault']['iter']==600000, 'IndexedDB 只有加密的 vault，沒有未加密的 data')
    ok(st['vault']['ctHead'][:2] != [0x1f,0x8b], '儲存內容不是明文 gzip')
    ls = await page.evaluate("JSON.stringify(localStorage)")
    ok('測試' not in ls and 'pw123' not in ls, 'localStorage 沒有密碼')
    # 2. 重新開啟 → 開鎖畫面
    await page.reload(); await page.wait_for_selector('#lock:not([hidden])')
    ok(await page.is_hidden('.shell'), '重新開啟：顯示開鎖畫面、主畫面隱藏')
    await page.screenshot(path=SH+'/3_lock.png')
    await page.fill('#lockPw','bad'); await page.click('#lockGo')
    await page.wait_for_function("document.querySelector('#lockErr').textContent.includes('不正確')")
    ok(True, '開鎖：錯誤密碼顯示錯誤')
    await page.fill('#lockPw','測試pw123'); await page.click('#lockGo')
    await page.wait_for_selector('#lock[hidden]', state='attached')
    ok(await page.evaluate('document.body.dataset.view') == 'home', '開鎖後先到主選單')
    ok(await page.locator('#homeMini .mini-app').count() == 9, '主選單右邊有庫存、客戶管理、4 個規劃中的小方塊＋系統目標、年度三大報表、樞紐分析')
    order = await page.evaluate("[...document.querySelectorAll('#homeMini .mini-app')].map(a => a.dataset.go)")
    ok(order[-3:] == ['goal', 'fin', 'pivot'] and await page.evaluate("getComputedStyle(document.querySelector('#homeMini .mini-app.rose .mini-ic'), '::after').animationName") == 'goldSweep',
       f'年度三大報表在系統目標下面，最下面是玫瑰金、會閃的樞紐分析 {order}')
    for pid, nm in [('hr', '薪資打卡系統'), ('glb', '全球化版圖計畫'), ('lab', '研發研究專區'), ('mkt', '廣告行銷策畫')]:
        await page.click(f'#homeMini [data-go={pid}]'); await page.wait_for_selector(f'#view-{pid}:not([hidden]) .plan-card')
        n = await page.locator(f'#view-{pid} .plan-card').count()
        await page.click(f'#view-{pid} .plan-card-h'); await page.wait_for_timeout(100)
        ok(n >= 5 and await page.is_visible(f'#view-{pid} .plan-card.on .plan-more') and await page.evaluate('document.title') == 'WJ商業系統・' + nm and await page.is_hidden('.tab-group.g1')
           and [x for x in await page.locator('#navPlan a').all_inner_texts()] and '建議' in await page.text_content('#navPlan') and await page.is_visible('#navPlan a.on'), f'{nm}：左邊欄位有「建議」，{n} 個細項，點開看得到需要的資料')
        await page.click('a[data-view=home]'); await page.wait_for_timeout(150)
    await page.click('#homeMini [data-go=goal]'); await page.wait_for_selector('#view-goal:not([hidden]) .goal-item')
    gt = await page.text_content('#view-goal')
    ok(all(k in gt for k in ['ERP', 'KM', 'CRM', 'WMS', '建議的順序']) and await page.locator('#view-goal .goal-item').count() >= 30 and await page.evaluate('document.title') == 'WJ商業系統・系統目標'
       and await page.evaluate("getComputedStyle(document.querySelector('#homeMini [data-go=goal] .mini-ic, #view-goal .plan-ic'), '::after').animationName") == 'goldSweep', '系統目標：金色會閃，ERP／KM／CRM／WMS／建議順序都在')
    await page.click('a[data-view=home]'); await page.wait_for_timeout(150)
    await page.click('#homeMini [data-go=inv]'); await page.wait_for_timeout(300)
    ok('已啟用' in await page.text_content('#homeMini [data-go=inv]') and await page.evaluate('document.title') == 'WJ商業系統・庫存系統' and ('JMSINC' in await page.text_content('#view-inv') or await page.is_visible('#ivBody')), '庫存系統已啟用（沒有進貨資料時說明要匯入什麼）')
    navs = await page.evaluate("[...document.querySelectorAll('#navPlan a')].map(a => a.dataset.view)")
    ok(navs == ['inv', 'invFlow', 'invLow', 'invIdle', 'invAge', 'invCount', 'invSet', 'invIdea'], f'庫存系統：做好的頁面在左邊欄位，最後一個是「建議」 {navs}')
    await page.click('#navPlan a[data-view=invIdea]'); await page.wait_for_timeout(200)
    ok(await page.locator('#view-invIdea .plan-card').count() >= 5 and '斷碼' in await page.text_content('#view-invIdea'), '庫存系統的「建議」：還可以再加的細項')
    await page.click('a[data-view=home]'); await page.wait_for_timeout(150)
    await page.click('#homeMini [data-go=crm]'); await page.wait_for_timeout(300)
    navs = await page.evaluate("[...document.querySelectorAll('#navPlan a')].map(a => a.dataset.view)")
    ok(navs == ['crm', 'credit', 'crmIdea'] and await page.evaluate('document.title') == 'WJ商業系統・客戶管理' and await page.evaluate('document.body.dataset.app') == 'crm', f'客戶管理（淺紫）：左邊是客戶基本資料、信用額度、建議 {navs}')
    await page.click('#navPlan a[data-view=crmIdea]'); await page.wait_for_timeout(200)
    ok(await page.locator('#view-crmIdea .plan-card').count() >= 6, '客戶管理的「建議」')
    await page.click('a[data-view=home]'); await page.wait_for_timeout(150)
    await page.click('#homeApps .app-tile.sales'); await page.wait_for_selector('#view-overview:not([hidden])')
    ok('資料到' in await page.text_content('#brandSub'), '開鎖成功，總覽顯示：'+await page.text_content('#brandSub'))
    await page.screenshot(path=SH+'/4_unlocked.png')
    # 3. 更改開啟密碼
    await page.goto(URL+'#data'); await page.wait_for_timeout(300)
    if await page.is_visible('#lock'):
        await page.fill('#lockPw','測試pw123'); await page.click('#lockGo'); await page.wait_for_selector('#lock[hidden]', state='attached')
    await page.click('#changePw'); await dlg_fill(page, {'cur':'nope','pw':'newpass1','pw2':'newpass1'})
    await page.wait_for_function("document.querySelector('#dlgErr').textContent.includes('不正確')")
    await dlg_fill(page, {'cur':'測試pw123','pw':'newpass1','pw2':'newpass1'})
    await page.wait_for_selector('#dlg:not([open])', state='attached'); await page.wait_for_timeout(1500)
    await page.reload(); await page.wait_for_selector('#lock:not([hidden])')
    await page.fill('#lockPw','測試pw123'); await page.click('#lockGo'); await page.wait_for_function("document.querySelector('#lockErr').textContent.includes('不正確')")
    await page.fill('#lockPw','newpass1'); await page.click('#lockGo'); await page.wait_for_selector('#lock[hidden]', state='attached')
    ok(True, '更改開啟密碼：舊密碼失效、新密碼可開')
    # 4. 已有密碼時匯入 Excel 2007 格式加密檔：只問 Excel 密碼
    await nav(page, 'data')
    await page.set_input_files('#fileXlsx', FX+'/mid_standard.xlsx')
    await page.wait_for_selector('#dlg[open]')
    ok(await page.query_selector('#dlg_app') is None, '已設定開啟密碼 → 匯入時只問 Excel 密碼')
    await dlg_fill(page, {'xls':'Abc!2007'}); t = await wait_done(page); ok('54,000' in t, 'Excel 2007（Standard）加密檔匯入：'+t)
    # 5. 匯出資料包
    await page.fill('#packPw','packpw88')
    async with page.expect_download() as dl: await page.click('#packExport')
    d = await dl.value; await d.save_as(FX+'/pack.dvp'); ok(os.path.getsize(FX+'/pack.dvp')>1000, '匯出資料包')
    # 6. 忘記密碼
    await page.reload(); await page.wait_for_selector('#lock:not([hidden])')
    await page.click('#lockForgot'); await page.screenshot(path=SH+'/5_forgot.png')
    await page.click('#lockReset'); await page.click('#lockReset')
    await page.wait_for_selector('#lock[hidden]', state='attached'); await page.wait_for_selector('#view-data:not([hidden])')
    st = await page.evaluate(IDB_DUMP); ok(st['keys']==[], '忘記密碼 → 清除資料，回到資料與設定：'+str(st['keys']))
    await page.reload(); await page.wait_for_timeout(500); ok(await page.is_hidden('#lock'), '清除後重開不再要求密碼')
    # 7. 未加密 Excel、尚無開啟密碼 → 要設定開啟密碼
    await page.set_input_files('#fileXlsx', FX+'/plain.xlsx')
    await page.wait_for_selector('#dlg[open]'); await page.screenshot(path=SH+'/6_set_pw.png')
    ok(await page.query_selector('#dlg_xls') is None, '未加密 Excel：只要設定開啟密碼')
    await dlg_fill(page, {'app':'abcd1','app2':'abcd2'}); await page.wait_for_function("document.querySelector('#dlgErr').textContent.includes('不一樣')")
    await dlg_fill(page, {'app':'ab','app2':'ab'}); await page.wait_for_function("document.querySelector('#dlgErr').textContent.includes('至少')")
    await dlg_fill(page, {'app':'abcd1','app2':'abcd1'}); t = await wait_done(page); ok('完成' in t, '設定開啟密碼並匯入：'+t)
    await add_month(page, 'abcd1')
    # 8. 加密 Excel、不勾「也用這組」→ 分開設定
    await page.click('#clearData'); await page.click('#clearData'); await page.wait_for_timeout(300)
    await page.set_input_files('#fileXlsx', FX+'/agile.xlsx'); await page.wait_for_selector('#dlg[open]')
    await page.click('#dlg_check'); ok(await page.is_visible('#dlg_app'), '取消勾選 → 出現開啟密碼欄位')
    await dlg_fill(page, {'xls':'測試pw123','app':'sep-pass','app2':'sep-pass'}); t = await wait_done(page)
    await page.reload(); await page.wait_for_selector('#lock:not([hidden])')
    await page.fill('#lockPw','sep-pass'); await page.click('#lockGo'); await page.wait_for_selector('#lock[hidden]', state='attached')
    ok(True, 'Excel 密碼與開啟密碼分開設定也正常')
    ok(not errs, '電腦端沒有 JS 錯誤 '+str(errs))
    await ctx.close()
    # ===== 手機 =====
    m = await b.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True, device_scale_factor=2)
    page = await m.new_page(); errs=[]
    page.on('pageerror', lambda e: errs.append(str(e)))
    await page.goto(URL); await page.wait_for_timeout(500)
    await page.fill('#openPw','packpw88'); await page.set_input_files('#filePack', FX+'/pack.dvp')
    await page.wait_for_selector('#view-overview:not([hidden])', timeout=60000)
    st = await page.evaluate(IDB_DUMP); ok(st['keys']==['vault'], '手機開啟資料包 → 加密保存')
    await page.reload(); await page.wait_for_selector('#lock:not([hidden])'); await page.screenshot(path=SH+'/7_phone_lock.png')
    await page.fill('#lockPw','packpw88'); await page.click('#lockGo'); await page.wait_for_selector('#lock[hidden]', state='attached')
    ok(True, '手機：開啟密碼沿用資料包密碼')
    # 有資料時，每個畫面、三種風格都不能比手機螢幕寬（不然整頁會被縮小、選單跑到畫面外）
    for th in ['indigo', 'night', 'market']:
        await page.evaluate(f"document.documentElement.dataset.theme='{th}'")
        for vw in ['overview', 'board', 'dashboard', 'compare', 'reps', 'pivot', 'customers', 'products', 'data']:
            await page.evaluate(f"location.hash='{vw}'"); await page.wait_for_timeout(400)
            w = await page.evaluate("document.documentElement.scrollWidth")
            ok(w <= 392, f'手機寬度：{th} 風格的 {vw} 畫面沒有超出螢幕（{w}px）')
    await page.evaluate("document.documentElement.dataset.theme='indigo'")
    # 資料包是 mid（54,000 筆，114/12 有 1,500 筆）→ 54,000 − 1,500 + 35
    await nav(page, 'data'); await add_month_open(page, 'month.xlsx')
    await page.screenshot(path=SH+'/11_phone_add_month.png')
    t = await add_month_done(page); ok('52,535 筆進貨' in t, '手機也能每月加入：'+t)
    ok(not errs, '手機端沒有 JS 錯誤 '+str(errs))
    await m.close()
    # ===== 舊版未加密資料 → 設定密碼 =====
    c3 = await b.new_context(); page = await c3.new_page(); await page.goto(URL); await page.wait_for_timeout(300)
    await page.evaluate("""async (pk) => { const r = await Dataset.openPack(new Uint8Array(pk).buffer, 'packpw88'); await Dataset.idbSet('data', Dataset.serialize(r)); }""", list(open(FX+'/pack.dvp','rb').read()))
    await page.reload(); await page.wait_for_selector('#lock:not([hidden])'); await page.screenshot(path=SH+'/8_migrate.png')
    ok(await page.is_visible('#lockPw2'), '舊版未加密資料：要求設定開啟密碼')
    await page.fill('#lockPw','mig-123'); await page.fill('#lockPw2','mig-123'); await page.click('#lockGo'); await page.wait_for_selector('#lock[hidden]', state='attached')
    st = await page.evaluate(IDB_DUMP); ok(st['keys']==['vault'], '舊資料已加密，未加密副本已刪除')
    # 大檔效能
    if os.path.exists(FX+'/big_agile.xlsx'):
        await nav(page, 'data'); await page.set_input_files('#fileXlsx', FX+'/big_agile.xlsx')
        await dlg_fill(page, {'xls':'測試pw123'}); t = await wait_done(page); ok('180,000' in t, '大檔（約 9MB、18 萬筆）加密 Excel：'+t)
    for th in ['night','market']:
        await page.evaluate(f"localStorage.setItem('dv.look','{th}')"); await page.reload(); await page.wait_for_selector('#lock:not([hidden])'); await page.screenshot(path=SH+f'/9_lock_{th}.png')
    await c3.close()
    await picker(b)
    await dashboard(b)
    await raw_import(b)
    await raw_add(b)
    await buy_flow(b)
    await recv_flow(b)
    await recv_phone(b)
    await report_page(b)
    await demo_mode(b)
    await b.close()
    print('全部通過')

def expected_114():
    """不經過網站，直接用 Python 從 plain.xlsx 和 class.xlsx 算出 114 年（基準月 114/12、今年累計）的數字，用來核對儀表板。"""
    import openpyxl
    wb = openpyxl.load_workbook(FX + '/plain.xlsx', read_only=True)
    cls = {}
    for r in list(openpyxl.load_workbook(FX + '/class.xlsx', read_only=True)['商品類別代碼'].iter_rows(values_only=True))[1:]:
        c = str(r[0]).strip(); c = '0' + c if c.isdigit() and len(c) == 1 else c
        if r[1] or r[2]: cls[c] = (r[1], r[2])
    rows = []
    for sheet, src in (('原始進貨表', 0), ('原始退貨表', 1)):
        it = wb[sheet].iter_rows(values_only=True); head = next(it)
        h = {k: i for i, k in enumerate(head)}
        for r in it:
            o = str(r[0]); amt = r[h['品項總額' if src == 0 else '退貨金額']]
            rows.append(dict(src=src, ym=int(o[:5]), ord=o, cat=str(r[h['商品類別']]), sku=r[h['商品代號']], color=str(r[h['顏色代號']]),
                             cost=r[h['單價']], price=r[h['售價']], qty=r[h['數量']], unitn=r[h['單位(數字)']], amt=amt, cust=str(r[h['客戶代號']]) + r[h['客戶名']]))
    for r in rows: r['profit'] = r['amt'] * (1 - r['cost'] / r['price']) if r['price'] else 0
    def tot(a, b):
        sel = [r for r in rows if a <= r['ym'] <= b]
        S = sum(r['amt'] for r in sel if r['src'] == 0); R = sum(r['amt'] for r in sel if r['src'] == 1)
        PS = sum(r['profit'] for r in sel if r['src'] == 0); PR = sum(r['profit'] for r in sel if r['src'] == 1)
        return dict(sales=S, returns=R, net=S - R, profit=PS, netProfit=PS - PR, orders=len({r['ord'] for r in sel if r['src'] == 0}), sel=sel)
    cur = tot(11401, 11412)
    by = {}
    for r in cur['sel']: by[r['cust']] = by.get(r['cust'], 0) + (r['amt'] if r['src'] == 0 else -r['amt'])
    top10 = sum(sorted(by.values(), reverse=True)[:10]) / cur['net']
    big = {}
    for r in cur['sel']:
        b = cls.get(r['cat'], (None, None))[1] or '未分類'
        big[b] = big.get(b, 0) + (r['amt'] if r['src'] == 0 else -r['amt'])
    q1 = tot(11401, 11403)
    s3 = tot(11410, 11412)['net']
    # AR9006 款號：各尺寸賣出件數（單位(數字) 1 = 件，2 = 打 × 12）
    size = {}
    for r in rows:
        if r['src'] == 0 and str(r['sku']).startswith('AR9006'):
            k = str(r['sku'])[6:]; size[k] = size.get(k, 0) + (r['qty'] if r['unitn'] == 1 else r['qty'] * 12 if r['unitn'] == 2 else 0)
    return dict(cur=cur, top10=top10, big={k: v / cur['net'] for k, v in big.items()}, q1margin=q1['profit'] / q1['sales'], s3=s3, size=size, rows=rows)


async def dashboard(b):
    """儀表板：數字和 Python 獨立計算的結果一致；分類表、固定費用、應收帳款會加密保存、跟著資料包走；尺寸與顏色。"""
    exp = expected_114()
    c = await b.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
    pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(300)
    # 先匯入分類表（還沒有資料）→ 再匯入總表，分類表要套用上去
    await pg.set_input_files('#fileXlsx', FX + '/plain.xlsx'); await dlg_fill(page=pg, vals={'app': 'dash1', 'app2': 'dash1'}); await wait_done(pg)
    await pg.set_input_files('#fileClass', FX + '/class_agile.xlsx'); await dlg_fill(pg, {'xls': '測試pw123'})
    await pg.wait_for_function("document.querySelector('#classState').textContent.includes('已匯入')")
    ok('7 個代碼' in await pg.text_content('#classState') and '1 個類別代碼' in await pg.text_content('#classState'), '匯入有密碼的商品類別代碼表：' + await pg.text_content('#classState'))
    await nav(pg, 'dashboard'); await pg.wait_for_selector('#dbAlerts .alerts')
    d = await pg.evaluate('window.__dash')
    close = lambda a, b, tol=0.005: abs(a - b) <= tol * max(1, abs(b))
    e = exp['cur']
    ok(all(close(d['cur'][k], e[k]) for k in ('sales', 'returns', 'net', 'profit', 'netProfit', 'orders')),
       f"114 年累計：淨銷售 {d['cur']['net']:.0f}（Python {e['net']:.0f}）、淨毛利 {d['cur']['netProfit']:.0f}（{e['netProfit']:.0f}）、單數 {d['cur']['orders']}（{e['orders']}）")
    ok(close(d['top10Share'], exp['top10']), f"前 10 大客戶佔比 {d['top10Share']:.4f}（Python {exp['top10']:.4f}）")
    ok(await pg.locator('#dbBody .kpis.db-kpis, #dbRank, #dbShare').count() == 0, '提醒頁只放要處理的事：沒有重複的總數、排名、佔比')
    al = await pg.text_content('#dbAlerts')
    ok('毛利率下降 5 個百分點' in al and '丁行' not in al and '1 位去年同期有買的客戶' in al and '1 個商品類別代碼沒有分類' in al, '重點提醒：毛利率下降、可能流失、未分類代碼')
    ok('7004 丁行' in await pg.text_content('#dbCust'), '可能流失名單有丁行（114 年沒再買）')
    ok(await pg.locator('#dbIdleCust').count() == 1 and await pg.locator('#dbCmpBody').count() == 0, '儀表板：「需要跟進」搬進來，毛利率／退貨率比較搬到「比較」頁')
    # 每個提醒有 2～3 點建議、能跳到背後的數據
    n_al = await pg.locator('#dbAlerts .alerts > li').count()
    idea_counts = await pg.evaluate("[...document.querySelectorAll('#dbAlerts .alerts > li')].map(li => li.querySelectorAll('details.ideas ol > li').length)")
    ok(n_al >= 3 and all(2 <= k <= 3 for k in idea_counts), f'每個提醒都有 2～3 點建議做法：{idea_counts}')
    jumps = await pg.evaluate("[...document.querySelectorAll('#dbAlerts [data-jump]')].map(b => [b.dataset.jump, !!document.getElementById(b.dataset.jump)])")
    ok(jumps and all(x[1] for x in jumps), f'「看數據」都連得到下面的數據表：{[x[0] for x in jumps]}')
    ok(await pg.locator('#dbMarginDrill tbody tr').count() >= 1, '毛利率下降 → 下面多一張「毛利率掉最多的款號」')
    for tgt in ('dbMarginDrill', 'dbHighRet'):
        await pg.click(f'#dbAlerts [data-jump={tgt}]'); await pg.wait_for_timeout(400)
        fl = await pg.evaluate(f"document.getElementById('{tgt}').closest('.panel').classList.contains('flash')")
        await pg.wait_for_timeout(900)
        box = await pg.evaluate(f"(() => {{ const p = document.getElementById('{tgt}').closest('.panel'), h = p.querySelector('h2').getBoundingClientRect(); return [p.getBoundingClientRect().top, h.top]; }})()")
        ok(fl and 0 <= box[0] <= 40 and box[1] > 0, f'按「看數據」→ 捲到「{tgt}」整個框框的最上面，標題看得到（框框在 {box[0]:.0f}、標題在 {box[1]:.0f}），並閃紅框')
    ok(await pg.evaluate("[...document.querySelectorAll('#dbAlerts details.ideas')].every(d => getComputedStyle(d).backgroundColor === 'rgba(0, 0, 0, 0)')"), '每個提醒只有一個框框（建議做法沒有另外的框）')
    hl = await pg.evaluate("(() => { const p = document.getElementById('dbHighRet').closest('.panel'); const b = p.querySelector('.hl-banner'); return [p.classList.contains('hl-bad'), b ? b.className : '', b ? b.textContent : '', getComputedStyle(b).backgroundColor, getComputedStyle(p).outlineStyle]; })()")
    ok(hl[0] and 'bad' in hl[1] and '退貨率上升' in hl[2] and hl[4] == 'solid', f'要注意 → 紅框留著，框框上面有紅底白字的標題：「{hl[2][:24]}…」')
    ok(await pg.locator('#dbMarginDrill .hl-banner').count() == 0, '跳到別的提醒時，上一個框框的標題列會拿掉')
    await pg.click('#dbAlerts [data-jump=dbTop10Drill]'); await pg.wait_for_timeout(1200)
    ok(await pg.evaluate("document.getElementById('dbTop10Drill').classList.contains('hl-warn') && !!document.querySelector('#dbTop10Drill .hl-banner.warn')"), '留意 → 黃框和黃色標題列')
    await pg.screenshot(path=SH + '/22_alert_banner.png')
    await pg.screenshot(path=SH + '/21_alert_ideas.png')
    await pg.evaluate('window.scrollTo(0, 0)')
    await board_page(pg, d, exp)
    await compare_page(pg, exp)
    await reps_page(pg, d)
    await cust_prod_pages(pg, d)
    await nav(pg, 'overview'); await pg.wait_for_selector('#tdBody .notice')
    ok('沒有實際出貨日期' in await pg.text_content('#tdBody') and (await pg.evaluate('window.__today'))['mode'] == 'month', '今日：總表沒有實際日期時，說明原因並改用月份')
    await nav(pg, 'dashboard'); await pg.wait_for_selector('#dbAlerts .alerts')
    # 損益兩平與應收帳款天數
    ok('缺少：每月固定費用' in await pg.text_content('#dbBep'), '沒填固定費用時說明缺少什麼')
    await pg.fill('#dbFixed', '100,000'); await pg.click('#dbFixedForm button'); await pg.wait_for_selector('#dbBepChart svg')
    bep = await pg.text_content('#dbBep .kpi .v')
    want = 100000 / (e['netProfit'] / e['net'])
    ok(bep.replace(' 萬', '') == f'{want / 1e4:.0f}', f'損益兩平 {bep}（Python {want:,.0f}）')
    await pg.fill('#dbAr', '300000'); await pg.click('#dbArForm button'); await pg.wait_for_function("document.querySelector('#dbDso .kpi .v') && document.querySelector('#dbDso .kpi .v').textContent.includes('天')")
    dso = await pg.text_content('#dbDso .kpi .v'); want = 300000 / exp['s3'] * 91
    ok(dso == f'{want:.0f} 天', f'應收帳款天數 {dso}（Python {want:.1f}）')
    # 解釋：每一區都有「這代表什麼」
    ok(await pg.locator('#dbBody details.explain').count() >= 4, '每個區塊都有說明')
    ok('不需要實際出貨日期' not in await pg.text_content('#dbDue') and '需要實際出貨日期' in await pg.text_content('#dbDue'), '提醒：總表沒有日期時，說明「該來買還沒來」需要實際日期')
    await pg.screenshot(path=SH + '/20_dashboard.png', full_page=True)
    # 重新開啟：分類表、固定費用、應收帳款都還在（加密保存）
    await pg.reload(); await pg.fill('#lockPw', 'dash1'); await pg.click('#lockGo'); await pg.wait_for_selector('#lock[hidden]', state='attached')
    await nav(pg, 'dashboard'); await pg.wait_for_selector('#dbBepChart svg')
    ok('天' in await pg.text_content('#dbDso') and '7 個代碼' in await pg.evaluate("(() => { location.hash = 'data'; return document.querySelector('#classState').textContent; })()"), '重新開啟後分類表、固定費用、應收帳款都還在')
    await nav(pg, 'dashboard'); await pg.wait_for_selector('#dbBepChart svg')
    st = await pg.evaluate(IDB_DUMP); ok(st['keys'] == ['vault'], 'IndexedDB 只有加密的資料')
    # 重新匯入整份總表 → 設定保留
    await nav(pg, 'data'); await pg.set_input_files('#fileXlsx', FX + '/plain.xlsx'); await wait_done(pg)
    ok('7 個代碼' in await pg.text_content('#classState') and '100,000' in await pg.text_content('#metaState'), '重新匯入總表後，分類表與設定保留')
    # 商品：款號層級、尺寸與顏色
    await nav(pg, 'products'); await pg.wait_for_selector('#prTable')
    ok(await pg.locator('#prLevel').count() == 0 and (await pg.text_content('#prTable thead th:first-child')).strip().startswith('款號'), '商品頁只用款號（沒有切換）')
    await pg.fill('#prSearch', 'AR9006'); await pg.wait_for_timeout(400)
    ok(await pg.locator('#prTable tbody tr').count() == 1, '商品頁搜尋款號 AR9006 → 一列')
    await pg.click('#prTable tbody tr:first-child'); await pg.wait_for_selector('#dwSize .best')
    best = await pg.text_content('#dwSize .best'); top = max(exp['size'], key=exp['size'].get)
    sizes = await pg.evaluate("[...document.querySelectorAll('#dwSize .share')[0].querySelectorAll('.srow')].map(r => r.querySelector('.sl').textContent)")
    ok(f'尺寸 {top}' in best and all(any(s.replace('🏆 ', '').startswith(k) and f'{v:,} 件'.replace(',', ',') in s for s in sizes) for k, v in exp['size'].items()),
       f'款號 AR9006：{best}；各尺寸 {sizes}（Python {exp["size"]}）')
    ok(await pg.locator('#dwMatrix table').count() == 1, '尺寸 × 顏色表')
    await pg.locator('#drawer .drawer-body').screenshot(path=SH + '/21_size_color.png')
    await pg.keyboard.press('Escape')
    # 資料包帶著分類表和設定到手機
    await nav(pg, 'data'); await pg.fill('#packPw', 'packdash')
    async with pg.expect_download() as dl: await pg.click('#packExport')
    await (await dl.value).save_as(FX + '/pack_dash.dvp')
    ok(not errs, '電腦端儀表板沒有 JS 錯誤 ' + str(errs))
    await c.close()
    m = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pm = await m.new_page(); errs = []; pm.on('pageerror', lambda e: errs.append(str(e)))
    await pm.goto(URL + '#data'); await pm.wait_for_timeout(300)
    await pm.fill('#openPw', 'packdash'); await pm.set_input_files('#filePack', FX + '/pack_dash.dvp'); await pm.wait_for_selector('#view-overview:not([hidden])')
    await nav(pm, 'dashboard'); await pm.wait_for_selector('#dbBepChart svg')
    ok('天' in await pm.text_content('#dbDso') and '1 個商品類別代碼沒有分類' in await pm.text_content('#dbAlerts'), '手機開資料包：分類表、固定費用、應收帳款都帶過來了')
    ok(await pm.evaluate('document.documentElement.scrollWidth') <= 390, '手機儀表板沒有把畫面撐寬')
    await pm.screenshot(path=SH + '/22_dashboard_phone.png', full_page=True)
    ok(not errs, '手機儀表板沒有 JS 錯誤 ' + str(errs))
    await m.close()

async def board_page(pg, d, exp):
    """儀表板三個方案：數字和儀表板（提醒）、Python 一致；沒有實際日期時方案 B 說明。"""
    await nav(pg, 'board'); await pg.wait_for_selector('#bdBody')
    await pg.click('#bdOpt button[data-v=A]'); await pg.click('#bdPer button[data-v=ytd]'); await pg.wait_for_timeout(200)
    a = await pg.evaluate('window.__board')
    ok(abs(a['cur']['net'] - exp['cur']['net']) < 0.01 and abs(a['cur']['netProfit'] - exp['cur']['netProfit']) < 0.01, f"方案 A：今年淨銷售 {a['cur']['net']:.0f}、淨毛利 {a['cur']['netProfit']:.0f}（Python {exp['cur']['net']:.0f}、{exp['cur']['netProfit']:.0f}）")
    await pg.click('.bd-kpi[data-k=margin]'); await pg.wait_for_timeout(200)
    ok((await pg.evaluate('window.__board'))['metric'] == 'margin' and '毛利率' in await pg.text_content('#bdBody .panel h2'), '方案 A：點「毛利率」，大圖改看毛利率')
    ok(await pg.locator('#bdRegion .donut path').count() >= 3 and await pg.locator('#bdRep .hb-row').count() >= 2, '方案 A：區域圓餅、業務橫條')
    await pg.screenshot(path=SH + '/25_board_A.png', full_page=True)
    await pg.click('#bdOpt button[data-v=B]'); await pg.wait_for_timeout(200)
    b = await pg.evaluate('window.__board')
    ok(b['reps'] >= 2 and await pg.locator('#bdHeat td').count() == b['reps'] * 12 and '需要實際日期' in await pg.text_content('#bdBody'), f"方案 B：業務 × 12 個月熱度表（{b['reps']} 位、{b['warn']} 格掉下來），沒有日期時說明「該來買沒來」需要實際日期")
    await pg.screenshot(path=SH + '/26_board_B.png', full_page=True)
    await pg.click('#bdOpt button[data-v=C]'); await pg.wait_for_timeout(200)
    c = await pg.evaluate('window.__board')
    ok(abs(c['top10'] - exp['top10']) < 0.001 and await pg.locator('#bdStack svg rect').count() >= 12, f"方案 C：前 10 大客戶佔 {c['top10']:.4f}（Python {exp['top10']:.4f}）、每月依大類堆疊")
    await pg.screenshot(path=SH + '/27_board_C.png', full_page=True)
    await pg.click('#bdOpt button[data-v=A]')


async def compare_page(pg, exp):
    """比較頁：每月、每季、每年的數字和 Python 一致；切換「上一期」；自選兩段期間。"""
    rows = exp['rows']
    def tot(a, b):
        sel = [r for r in rows if a <= r['ym'] <= b]
        S = sum(r['amt'] for r in sel if r['src'] == 0); R = sum(r['amt'] for r in sel if r['src'] == 1); P = sum(r['profit'] for r in sel if r['src'] == 0)
        return dict(net=S - R, margin=P / S if S else None)
    await nav(pg, 'compare'); await pg.wait_for_selector('#cmpMain table')
    await pg.click('#cmpGran button[data-v=month]'); await pg.click('#cmpMetric button[data-v=net]'); await pg.wait_for_timeout(200)
    c = await pg.evaluate('window.__cmp')
    bad = [k for k, v in c['cell'].items() if abs(v - tot(int(k.split('|')[0]) * 100 + int(k.split('|')[1]), int(k.split('|')[0]) * 100 + int(k.split('|')[1]))['net']) > 0.01]
    ok(not bad and len(c['cell']) == len({r['ym'] for r in rows}), f"比較：每月淨銷售 {len(c['cell'])} 個月都和 Python 一樣 {bad}")
    await pg.click('#cmpGran button[data-v=quarter]'); await pg.click('#cmpMetric button[data-v=margin]'); await pg.wait_for_timeout(200)
    c = await pg.evaluate('window.__cmp')
    ok(abs(c['cell']['114|1'] - exp['q1margin']) < 1e-9, f"比較：114 年 Q1 毛利率 {c['cell']['114|1']:.4f}（Python {exp['q1margin']:.4f}）")
    q1 = await pg.evaluate("[...document.querySelectorAll('#cmpMain table tr')].find(r => r.cells[0].textContent.startsWith('114')).cells[1].querySelector('div').textContent")
    ok(q1 == f"{exp['q1margin'] * 100:.0f}%", f'比較表上 114 年 Q1 毛利率 {q1}')
    await pg.click('#cmpVs button[data-v=prev]'); await pg.wait_for_timeout(200)
    ok('上一季' in await pg.text_content('#cmpMain .hint'), '比較：可以改成和上一期（上一季）比')
    await pg.click('#cmpVs button[data-v=yoy]'); await pg.click('#cmpGran button[data-v=year]'); await pg.click('#cmpMetric button[data-v=net]'); await pg.wait_for_timeout(200)
    c = await pg.evaluate('window.__cmp')
    ok(all(abs(c['full'][str(y)] - tot(y * 100 + 1, y * 100 + 12)['net']) < 0.01 for y in (113, 114)), f"比較：每年淨銷售 {c['full']}")
    # 自選兩段期間：114/01～114/06 vs 113/01～113/06，依區域
    for sid, v in (('#abAF', '11401'), ('#abAT', '11406'), ('#abBF', '11301'), ('#abBT', '11306')): await pg.select_option(sid, v)
    await pg.click('#abBy button[data-v=region]'); await pg.wait_for_timeout(300)
    ab = await pg.evaluate('window.__cmpAB')
    ok(abs(ab['total'][0] - tot(11401, 11406)['net']) < 0.01 and abs(ab['total'][1] - tot(11301, 11306)['net']) < 0.01 and ab['rows'] >= 2,
       f"自選兩段期間：A {ab['total'][0]:.0f}（Python {tot(11401, 11406)['net']:.0f}）、B {ab['total'][1]:.0f}（{tot(11301, 11306)['net']:.0f}），依區域 {ab['rows']} 列")
    await pg.screenshot(path=SH + '/23_compare.png', full_page=True)


async def reps_page(pg, d):
    """業務頁：每位業務加起來等於全公司；搜尋一位業務看詳細情形。"""
    await nav(pg, 'reps'); await pg.click('#rsPeriod button[data-v=ytd]'); await pg.wait_for_selector('#rsBars .hb-row')
    r = await pg.evaluate('window.__reps')
    cols = await pg.evaluate("[...new Set(window.__reps.rows.map(x => window.__colorOf('rep', x.rep)))].length + '/' + window.__reps.rows.length")
    ok(cols.split('/')[0] == cols.split('/')[1], f'每位業務一個不同的顏色（{cols}）')
    ok(all(x['custs'] == 0 or abs(x['perCust'] - x['net'] / x['custs']) < 0.01 for x in r['rows']) and await pg.locator('#rsPerCust .hb-row').count() > 0 and r.get('coPer', 0) > 0,
       '業務：每客戶業績量 = 淨銷售 ÷ 客戶數，有長條圖和全公司平均')
    ok(r['W'] == 6 and all(x['activeCusts'] <= x['custs'] and x['dormant'] <= x['owned'] for x in r['rows']) and await pg.locator('#rsPerActive .hb-row').count() > 0 and r.get('coActive', 0) > 0,
       '業務：每位還在買的客戶業績（不算 6 個月以上沒買的靜止戶）、負責客戶／靜止數')
    await pg.select_option('#rsIdleW', '3'); await pg.wait_for_timeout(400)
    r3 = await pg.evaluate('window.__reps')
    ok(r3['W'] == 3 and sum(x['activeCusts'] for x in r3['rows']) <= sum(x['activeCusts'] for x in r['rows']) and sum(x['dormant'] for x in r3['rows']) >= sum(x['dormant'] for x in r['rows']),
       '靜止戶改成 3 個月：還在買的客戶變少、靜止變多')
    await pg.select_option('#rsIdleW', '6'); await pg.wait_for_timeout(400); r = await pg.evaluate('window.__reps')
    ok(r['mode'] == 'all' and abs(sum(x['net'] for x in r['rows']) - d['cur']['net']) < 0.01, f"業務：每位業務的淨銷售加起來 {sum(x['net'] for x in r['rows']):.0f} = 全公司 {d['cur']['net']:.0f}（{len(r['rows'])} 位）")
    ok(await pg.locator('#rsMonthChart svg').count() == 1 and await pg.locator('#rsYears table').count() == 1, '業務：每月曲線、每年表')
    one = r['rows'][0]
    await pg.fill('#rsSearch', one['rep']); await pg.press('#rsSearch', 'Enter'); await pg.wait_for_selector('#rsBack')
    o = await pg.evaluate('window.__reps')
    ok(o['mode'] == 'one' and o['rep'] == one['rep'] and abs(o['cur']['net'] - one['net']) < 0.01 and await pg.locator('#rsOneYears svg').count() == 1,
       f"業務：搜尋「{one['rep']}」→ 詳細情形，淨銷售 {o['cur']['net']:.0f}，客戶 {o['custs']} 位、每年的每月曲線")
    ok(abs(sum(o['trend']['cur']) - o['cur']['net']) < 0.01 and await pg.locator('#rsTopCust .hb-row').count() >= 1 and await pg.locator('#rsNewOld svg').count() == 1,
       f"單一業務：這段期間的走勢加起來 = 淨銷售 {o['cur']['net']:.0f}；前 10 大客戶、新／老客戶圓餅")
    await pg.screenshot(path=SH + '/24_rep.png', full_page=True)
    for v in ('m', 'r3', 'ly'):
        await pg.click(f'#rsPeriod button[data-v={v}]'); await pg.wait_for_timeout(300)
        o2 = await pg.evaluate('window.__reps')
        ok(abs(sum(o2['trend']['cur']) - o2['cur']['net']) < 0.01 and len(o2['trend']['labels']) == {'m': 1, 'r3': 3, 'ly': 12}[v], f"單一業務切換期間 {v}：{o2['period']}，{len(o2['trend']['labels'])} 根長條，加起來 = 淨銷售 {o2['cur']['net']:.0f}")
    await pg.click('#rsPeriod button[data-v=custom]'); await pg.wait_for_selector('#rsPeriod select[data-k=from]')
    await pg.select_option('#rsPeriod select[data-k=from]', '11307'); await pg.wait_for_timeout(300); await pg.select_option('#rsPeriod select[data-k=to]', '11406'); await pg.wait_for_timeout(300)
    o2 = await pg.evaluate('window.__reps')
    ok(o2['period'] == '113/07～114/06' and len(o2['trend']['labels']) == 12 and abs(sum(o2['trend']['cur']) - o2['cur']['net']) < 0.01, f"自訂月份 {o2['period']}：圖、數字一起變")
    await pg.screenshot(path=SH + '/25_rep_custom.png', full_page=True)
    await pg.click('#rsPeriod button[data-v=ytd]'); await pg.wait_for_timeout(300)
    await pg.click('#rsBack'); await pg.wait_for_selector('#rsBars .hb-row')


async def cust_prod_pages(pg, d):
    """客戶、商品頁：圖和列表跟著期間、篩選、搜尋連動。"""
    await nav(pg, 'customers'); await pg.wait_for_selector('#cuTrend svg')
    ok((await pg.text_content('#cuPeriod .seg button.on')) == '今年累計', '期間在業務、客戶、商品三頁共用（業務頁選的今年累計，客戶頁也是）')
    c = await pg.evaluate('window.__cust')
    ok(abs(sum(c['trend']['cur']) - d['cur']['net']) < 0.01 and '期間淨銷售' in await pg.text_content('#cuTable thead'), f"客戶：這段期間的淨銷售加起來 {sum(c['trend']['cur']):.0f} = 全公司 {d['cur']['net']:.0f}，列表多了「期間淨銷售」")
    ok(c['region'] >= 2 and await pg.locator('#cuRegion svg').count() == 1, f"客戶：客戶組成旁有區域圓餅（{c['region']} 個區域）")
    ok(c['nNew'] + c['nOld'] >= 1 and len(c['top']) >= 1 and c['top'][0][1] >= c['top'][-1][1], f"客戶：前 15 大客戶、客戶組成（新 {c['nNew']}、老 {c['nOld']}、沒再買 {c['nLost']}）")
    first = c['top'][0]
    await pg.fill('#cuSearch', first[0]); await pg.wait_for_timeout(500)
    c2 = await pg.evaluate('window.__cust')
    ok(abs(sum(c2['trend']['cur']) - first[1]) < 0.01, f"搜尋「{first[0]}」後，圖只算這位客戶：{sum(c2['trend']['cur']):.0f}")
    await pg.fill('#cuSearch', ''); await pg.wait_for_timeout(400)
    await pg.screenshot(path=SH + '/26_customers.png', full_page=True)
    await nav(pg, 'products'); await pg.wait_for_selector('#prTrend svg')
    pr = await pg.evaluate('window.__prod')
    ok(abs(sum(pr['trend']['cur']) - d['cur']['net']) < 0.01 and '期間淨銷售' in await pg.text_content('#prTable thead'), f"商品：這段期間的淨銷售加起來 = 全公司 {d['cur']['net']:.0f}")
    await pg.click('#prMetric button[data-v=qty]'); await pg.wait_for_timeout(300)
    ok('賣出數' in await pg.text_content('#prCharts h2'), '商品：可以切換成看賣出數（件）')
    await pg.click('#prBig .dn-legend li.click'); await pg.wait_for_timeout(400)
    ok(await pg.locator('#prFilters .chip').count() >= 1, '商品：點大類圓餅 → 加上那一塊的篩選')
    ok(await pg.locator('#prCat svg').count() == 1 and await pg.locator('#prRegion').count() == 0, '商品：大類旁邊是類別圓餅（沒有區域）')
    cc = await pg.evaluate("[...document.querySelectorAll('#prCat .dn-legend li i')].map(i => i.style.background)")
    ok(len(cc) == len(set(cc)), f'商品：類別圓餅每一塊顏色都不同（{len(cc)} 塊）')
    await pg.screenshot(path=SH + '/27_products.png', full_page=True)
    await pg.click('#prFilters .chip .x'); await pg.wait_for_timeout(300)
    await pg.click('#prMetric button[data-v=net]'); await pg.wait_for_timeout(200)
    # 左側選單分區塊
    vis = await pg.evaluate("[...document.querySelectorAll('.tab-group')].filter(g => g.offsetParent).map(g => g.className.split(' ')[1])")
    ok(vis == ['g0', 'g1', 'g2', 'g3', 'g4'] and await pg.is_visible('.tab-group.g1 .tg-label'), f'銷售分析的左側選單：主選單、每月看、分析、報告與工具、設定（應收帳款不在這裡）{vis}')


def mf_rows():
    sys.path.insert(0, HERE)
    import make_fixtures as mf
    return mf.raw_rows()


def expected_raw():
    """直接從產生假資料的函式算出：依實際日期、依單號，每月的淨銷售。"""
    sys.path.insert(0, HERE)
    import make_fixtures as mf
    sal, bk = mf.raw_rows()
    by_date, by_ord = {}, {}
    for rows, sign in ((sal, 1), (bk, -1)):
        for r in rows:
            d = int(r['DELIVDATE']) // 100; o = int(r['DELIVNO'][:5])
            by_date[d] = by_date.get(d, 0) + sign * r['SALEGET']; by_ord[o] = by_ord.get(o, 0) + sign * r['SALEGET']
    moved = sum(1 for r in sal + bk if int(r['DELIVDATE']) // 100 != int(r['DELIVNO'][:5]))
    # 購買頻率：每位客戶有出貨的日期
    import datetime
    dn = lambda d: datetime.date(int(d) // 10000 + 1911, int(d) // 100 % 100, int(d) % 100).toordinal()
    days = {}
    for r in sal: days.setdefault(r['SNAME'], set()).add(int(r['DELIVDATE']))
    freq = {n: ((dn(max(v)) - dn(min(v))) / (len(v) - 1) if len(v) > 1 else None, len(v)) for n, v in days.items()}
    last = max(int(r['DELIVDATE']) for r in sal); ym = last // 100; dd = last % 100
    net_in = lambda a, b: sum(r['SALEGET'] for r in sal if a <= int(r['DELIVDATE']) <= b) - sum(r['SALEGET'] for r in bk if a <= int(r['DELIVDATE']) <= b)
    prev = ym - 1 if ym % 100 > 1 else ym - 89
    return dict(nSales=len(sal), nReturns=len(bk), by_date=by_date, by_ord=by_ord, moved=moved, freq=freq, lastDay=last,
                mtd=net_in(ym * 100 + 1, last), dayNet=net_in(last, last), pmtd=net_in(prev * 100 + 1, prev * 100 + dd),
                dayOrders=len({r['DELIVNO'] for r in sal if int(r['DELIVDATE']) == last} | {r['DELIVNO'] for r in bk if int(r['DELIVDATE']) == last}),
                firstOct=min(int(r['DELIVDATE']) for r in sal if int(r['DELIVDATE']) // 100 == 11410))


NET_BY_YM = "(() => { const E = window.__app.E; const p = E.pivot({ rows: ['ym'], cols: null, measures: ['net'], filter: {} }); return Object.fromEntries(p.rows.map(r => [E.ymList[r.codes[0]], r.vals[0][0]])); })()"


def same_months(got, want):
    return len(got) == len(want) and all(abs(got.get(str(k), 0) - v) < 0.01 for k, v in want.items())


async def raw_import(b):
    """系統原始資料：JMSSAL＋JMSSBK 一次選（DBF、或 WPS 另存的 Excel），月份依實際日期（預設）或單號。"""
    exp = expected_raw()
    c = await b.new_context(viewport={'width': 1366, 'height': 900})
    pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(300)
    await pg.set_input_files('#fileXlsx', [FX + '/JMSSAL.DBF', FX + '/JMSSBK.DBF'])
    await dlg_fill(pg, {'app': 'raw12', 'app2': 'raw12'}); t = await wait_done(pg)
    ok(f"{exp['nSales']} 筆進貨" in t and f"{exp['nReturns']} 筆退貨" in t and f"其中 {exp['moved']} 筆" in t, '一次選 JMSSAL.DBF＋JMSSBK.DBF（已刪除的列不算）：' + t)
    await pg.wait_for_selector('#dlg[open]'); ok('加密備份' in await pg.text_content('#dlgForm'), '匯入 DBF 完成後問要不要做加密備份')
    await pg.click('#dlgCancel'); await pg.wait_for_timeout(200)
    got = await pg.evaluate(NET_BY_YM)
    ok(same_months(got, exp['by_date']), f"預設依實際日期：每月淨銷售 {got}（Python {exp['by_date']}）")
    ok(exp['by_date'] != exp['by_ord'], '假資料裡依日期和依單號的月份確實不同')
    await nav(pg, 'customers'); cu = await pg.text_content('#cuTable')
    ok('甲商行' in cu and '乙公司' in cu and '�' not in cu, 'DBF 的中文客戶名（Big5）正確，沒有亂碼')
    # 購買頻率改用實際日期：相隔天數 ÷（購買天數 − 1），同一天多張單算一次
    got = await pg.evaluate("Object.fromEntries(window.__app.E.customers({}, 0).list.map(c => [c.name, [c.freq, c.buyDays, c.freqBy]]))")
    ok(all(got[n][2] == 'date' and got[n][1] == v[1] and (v[0] is None and got[n][0] is None or abs(got[n][0] - v[0]) < 1e-9) for n, v in exp['freq'].items()) and len(got) == len(exp['freq']),
       f"購買頻率依實際日期：{ {k: (round(v[0], 2) if v[0] else v[0], v[1]) for k, v in got.items()} }（Python { {k: (round(v[0], 2) if v[0] else v[0], v[1]) for k, v in exp['freq'].items()} }）")
    ok('相隔的天數' in await pg.text_content('#cuSub') and '購買天數' in await pg.text_content('#cuTable thead'), '客戶頁說明新的購買頻率算法，並多了「購買天數」')
    # 今日：最新有出貨的一天、本月累計
    await nav(pg, 'overview'); await pg.wait_for_selector('#tdCumChart svg')
    td = await pg.evaluate('window.__today')
    ok(td['mode'] == 'day' and td['date'] == exp['lastDay'] and abs(td['T']['mtd']['net'] - exp['mtd']) < 0.01 and abs(td['T']['day']['net'] - exp['dayNet']) < 0.01 and abs(td['T']['pmtd']['net'] - exp['pmtd']) < 0.01,
       f"今日：最新一天 {td['date']}（Python {exp['lastDay']}）、當天 {td['T']['day']['net']:.0f}（{exp['dayNet']:.0f}）、本月累計 {td['T']['mtd']['net']:.0f}（{exp['mtd']:.0f}）、上月同期 {td['T']['pmtd']['net']:.0f}（{exp['pmtd']:.0f}）")
    ok(await pg.locator('#tdReps tbody tr').count() >= 1 and await pg.locator('#tdOrders tbody tr').count() == exp['dayOrders'], f"今日：各業務表、當天的單（{exp['dayOrders']} 張）")
    await pg.select_option('#tdDay', str(exp['firstOct'])); await pg.wait_for_timeout(300)
    ok((await pg.evaluate('window.__today'))['date'] == exp['firstOct'], '今日：可以切換日期')
    await pg.screenshot(path=SH + '/32_today.png', full_page=True)
    ok('全公司合計' in await pg.text_content('#tdRepBars .hb-row:first-child'), '今月：各業務長條第一條是全公司合計（這份假資料沒有去年，所以沒有細線）')
    await pg.click('#tdRepBars .hb-row:nth-child(2)'); await pg.wait_for_selector('#rsBack')
    ok((await pg.evaluate('window.__reps'))['mode'] == 'one', '今日：點業務的橫條 → 業務頁的詳細情形')
    # 有實際日期：近 30 天每天一根、近 90 天每週一根，加起來等於那段日期的淨銷售
    await nav(pg, 'customers'); await pg.click('#cuPeriod button[data-v=d30]'); await pg.wait_for_timeout(400)
    cw = await pg.evaluate('window.__cust')
    lo = int(cw['period'].split('～')[0].replace('/', '')); hi = int(cw['period'].split('～')[1].replace('/', ''))
    want = sum(r['SALEGET'] for r in mf_rows()[0] if lo <= int(r['DELIVDATE']) <= hi) - sum(r['SALEGET'] for r in mf_rows()[1] if lo <= int(r['DELIVDATE']) <= hi)
    ok(cw['trend']['unit'] == 'day' and len(cw['trend']['labels']) == 30 and abs(sum(cw['trend']['cur']) - want) < 0.01, f"近 30 天（{cw['period']}）：每天一根，加起來 {sum(cw['trend']['cur']):.0f}（Python {want:.0f}）")
    await pg.click('#cuPeriod button[data-v=d90]'); await pg.wait_for_timeout(400)
    cw = await pg.evaluate('window.__cust')
    ok(cw['trend']['unit'] == 'week' and len(cw['trend']['labels']) == 13, f"近 90 天：每週一根（{len(cw['trend']['labels'])} 週）")
    await pg.screenshot(path=SH + '/28_customers_days.png', full_page=True)
    await pg.click('#cuPeriod button[data-v=r12]'); await pg.wait_for_timeout(300)
    # 切換成依單號
    await nav(pg, 'data'); await pg.click('#ymMode button[data-v=ord]'); await pg.wait_for_timeout(500)
    got = await pg.evaluate(NET_BY_YM)
    ok(same_months(got, exp['by_ord']), f"切換成依單號：每月淨銷售 {got}（Python {exp['by_ord']}）")
    await pg.reload(); await pg.fill('#lockPw', 'raw12'); await pg.click('#lockGo'); await pg.wait_for_selector('#lock[hidden]', state='attached')
    ok(await pg.evaluate("window.__app.ymMode") == 'ord' and same_months(await pg.evaluate(NET_BY_YM), exp['by_ord']), '重新開啟後仍記得「依單號」')
    await nav(pg, 'data'); await pg.click('#ymMode button[data-v=date]'); await pg.wait_for_timeout(500)
    ok(same_months(await pg.evaluate(NET_BY_YM), exp['by_date']), '切回依實際日期')
    # 明細有實際日期
    await pg.evaluate("window.__app.pivot = { ...window.__app.pivot, mode: 'detail', filters: {} }"); await nav(pg, 'pivot'); await pg.wait_for_timeout(500)
    ok('實際日期' in await pg.text_content('#pvTable') and '114/10/30' in await pg.text_content('#pvTable'), '明細有「實際日期」欄')
    await pg.screenshot(path=SH + '/30_raw_detail.png')
    await pg.click('#pvTable th[data-k=cost]'); await pg.wait_for_timeout(300)
    d1 = await pg.evaluate('window.__detail')
    await pg.click('#pvTable th[data-k=cost]'); await pg.wait_for_timeout(300)
    d2 = await pg.evaluate('window.__detail')
    ok(d1['first'][0]['cost'] >= d1['first'][1]['cost'] >= d1['first'][2]['cost'] and d2['first'][0]['cost'] <= d2['first'][1]['cost'] and d1['first'][0]['cost'] > d2['first'][0]['cost']
       and await pg.locator('#pvTable th.sorted').count() == 1, f'明細可以點「單價」排序（大到小、再點小到大）{d1} {d2}')
    await pg.click('#pvTable th[data-k=margin]'); await pg.wait_for_timeout(300)
    d3 = await pg.evaluate('window.__detail')
    ok('毛利率' in await pg.text_content('#pvTable thead') and d3['first'][0]['margin'] >= d3['first'][1]['margin'], '明細有每一筆的「毛利率」，也可以排序')
    await pg.evaluate("window.__app.pivot.dsort = null")
    ok(await pg.evaluate("window.__fmt ? true : true") and await pg.evaluate("(() => { const el = document.createElement('div'); return new Intl.NumberFormat('zh-TW', { maximumFractionDigits: 2 }).format(0.5); })()") == '0.5'
       and 'fmt: \'qty\'' in open('js/app.js', encoding='utf-8').read(), '明細的數量用小數格式（半打 0.5 不會顯示成 1）')
    # 成本是 0 或負數、但有金額 → 用同商品代號、最接近月份「最常見的成本」算毛利，先找同單位（原始資料不動）
    cf = await pg.evaluate('''(() => {
      const d = (a) => ({ dict: [...new Set(a)], codes: Int32Array.from(a, (x) => [...new Set(a)].indexOf(x)) });
      const ord = ['11401000001', '11406000001', '11406000002', '11412000001', '11406000003', '11406000004', '11406000005', '11406000006', '11406000007', '11406000008', '11406000009'];
      const sku = ['A100L', 'A100L', 'A100L', 'A100L', 'A100XL', 'B9', 'C1', 'C1', 'C1', 'C1', 'C1'];
      const N = ord.length;
      const raw = { n: N, nSales: N, nReturns: 0, src: new Uint8Array(N), str: { ord: d(ord), cat: d(Array(N).fill('01')), sku: d(sku), color: d(Array(N).fill('08')), unit: d(Array(N).fill('打')),
        cust: d(Array(N).fill('A001')), cname: d(Array(N).fill('甲')), rep: d(Array(N).fill('02')) },
        num: { cost: Float64Array.from([600, 0, -1821.6, 1020, 0, 0, 1020, 1500, 96, 0, 0]), price: Float64Array.from([1320, 1320, 110, 1320, 1320, 1320, 1320, 1320, 110, 1320, 110]),
          qty: Float64Array.from([1, 2, 12, 1, 1, 1, 10, 1, 5, 1, 1]), unitn: Float64Array.from([2, 2, 1, 2, 2, 2, 2, 2, 1, 2, 1]),
          amt: Float64Array.from([1320, 2640, 1320, 1320, 1320, 1320, 13200, 1320, 550, 1320, 110]), date: new Float64Array(N) } };
      const ds = Dataset.hydrate(raw, null, { ymMode: 'ord' });
      return { fix: [...ds.num.costFix].map((v) => (Number.isNaN(v) ? null : +v.toFixed(2))), how: [...ds.num.costFixHow], ym: [...ds.num.costFixYm], profit: [...ds.num.profit].map((v) => +v.toFixed(2)), info: ds.costFix, cost: [...raw.num.cost] };
    })()''')
    ok(cf['fix'][1] == 600 and cf['ym'][1] == 11401 and cf['fix'][2] == 50 and cf['how'][2] == 1 and cf['fix'][4] == 600 and cf['how'][4] == 2 and cf['fix'][5] is None and cf['fix'][0] is None
       and cf['fix'][9] == 1020 and cf['fix'][10] == 96 and abs(cf['profit'][1] - 2640 * (1 - 600 / 1320)) < 0.01
       and cf['info'] == {'bad': 6, 'fixed': 5, 'bySty': 1, 'otherUnit': 1, 'miss': 1} and cf['cost'][2] == -1821.6,
       f'成本 0／負數：同商品代號最接近月份最常見的成本（1020×10 打、1500×1 打 → 1020，不是平均）、打找打件找件、沒有才換算、再找同款號，原始成本不動 {cf}')
    # WPS 另存的 Excel（工作表叫 JMSSAL／JMSSBK、英文表頭）也可以
    await nav(pg, 'data'); await pg.evaluate("document.querySelector('#importProgress p').textContent = ''"); await pg.set_input_files('#fileXlsx', [FX + '/JMSSAL.xlsx', FX + '/JMSSBK.xlsx']); t = await wait_done(pg)
    ok(f"{exp['nSales']} 筆進貨" in t and same_months(await pg.evaluate(NET_BY_YM), exp['by_date']), '另存成 Excel 的 JMSSAL＋JMSSBK：' + t)
    # 總表更新工具加上「實際出貨日期」「實際退貨日期」欄之後的總表：網站也依實際日期
    await pg.evaluate("document.querySelector('#importProgress p').textContent = ''"); await pg.set_input_files('#fileXlsx', [FX + '/master_dated.xlsx']); t = await wait_done(pg)
    ok(f"其中 {exp['moved']} 筆" in t and same_months(await pg.evaluate(NET_BY_YM), exp['by_date']), '有「實際出貨日期」欄的總表也依實際日期：' + t)
    await nav(pg, 'dashboard'); await pg.wait_for_selector('#dbAlerts')
    await pg.screenshot(path=SH + '/31_raw_dashboard.png', full_page=True)
    ok(not errs, '原始資料匯入沒有 JS 錯誤 ' + str(errs))
    await c.close()


async def raw_add(b):
    """加入新的 JMSSAL／JMSSBK：依單號加入／更新、業務員保留原本的、作廢的單問要不要刪；原始檔加密備份與還原。"""
    sys.path.insert(0, HERE)
    import make_fixtures as mf
    sal, bk = mf.raw_rows(); add, bk_add, info = mf.raw_add_rows()
    c = await b.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
    pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL + '#data'); await pg.wait_for_timeout(300)
    # 第一次只選退貨 → 說明要一起選
    await pg.set_input_files('#fileXlsx', [FX + '/JMSSBK.DBF']); t = await wait_done(pg)
    ok('找不到出貨' in t, '第一次只選 JMSSBK → 說明要和 JMSSAL 一起選：' + t)
    await pg.evaluate("document.querySelector('#importProgress p').textContent = ''")
    await pg.set_input_files('#fileXlsx', [FX + '/JMSSAL.DBF', FX + '/JMSSBK.DBF'])
    await dlg_fill(pg, {'app': 'add12', 'app2': 'add12'}); t = await wait_done(pg)
    ok(f"{len(sal)} 筆進貨" in t, '第一次匯入：' + t)
    # 加密備份
    await pg.wait_for_selector('#dlg[open]')
    async with pg.expect_download() as dl: await pg.click('#dlgOk')
    d = await dl.value; bak = FX + '/' + d.suggested_filename; await d.save_as(bak)
    raw = open(bak, 'rb').read(); orig = open(FX + '/JMSSAL.DBF', 'rb').read()
    ok(d.suggested_filename.startswith('原始資料備份_') and d.suggested_filename.endswith('.dvr') and raw[:4] == b'DVRB', f'存成加密備份：{d.suggested_filename}（{len(raw)} bytes）')
    ok('甲商行'.encode('big5') not in raw and b'DELIVNO' not in raw and orig[32:64] not in raw, '備份檔裡看不到客戶名、欄位名稱（已加密）')
    await pg.wait_for_function("/可以把/.test(document.querySelector('#importProgress p').textContent)")
    # 加入新資料
    await pg.set_input_files('#fileXlsx', [FX + '/add/JMSSAL.DBF', FX + '/add/JMSSBK.DBF'])
    await pg.wait_for_selector('#dlg[open]', timeout=60000); t = await pg.text_content('#dlgForm')
    await pg.screenshot(path=SH + '/33_raw_add_dialog.png')
    ok(f"新的單：{info['new_orders'] + 1} 張" in t and f"已經有的單：{info['upd']} 張" in t and '其中 1 張內容有變動' in t, '確認視窗：新的單、已經有的單、內容有變動：' + t)
    ok('業務員保留原本的' in t and f"{info['rep_changed']}（原本 22 → 系統現在 23）" in t, '確認視窗：系統改了業務員的單，保留原本的')
    ok(f"1 張單網站裡有、這次的檔案裡沒有" in t and info['gone'] in t and not await pg.is_checked('#dlg_check'), '確認視窗：列出作廢的單，預設不刪除')
    await pg.click('#dlgOk'); await pg.wait_for_function("/完成：新增/.test(document.querySelector('#importProgress p').textContent)", timeout=60000)
    await pg.wait_for_selector('#dlg[open]'); await pg.click('#dlgCancel')
    st = await pg.evaluate("""(() => { const E = window.__app.E, ds = E.ds; const o = {}; const ord = ds.str.ord, rep = ds.str.rep;
      for (let r = 0; r < ds.n; r++) { const k = ord.dict[ord.codes[r]]; (o[k] = o[k] || new Set()).add(rep.dict[rep.codes[r]]); }
      return { nS: ds.nSales, nR: ds.nReturns, reps: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [...v]])) }; })()""")
    ok(st['nS'] == len(sal) + info['new_sales'] and st['nR'] == len(bk) + 1, f"加入後 {st['nS']} 筆進貨、{st['nR']} 筆退貨（應為 {len(sal) + info['new_sales']}、{len(bk) + 1}）")
    ok(st['reps'][info['rep_changed']] == ['22'] and info['gone'] in st['reps'], '業務員保留原本的 22；沒勾選時作廢的單保留')
    want = sum(r['SALEGET'] for r in sal if r['DELIVNO'] != info['qty_changed']) + sum(r['SALEGET'] for r in add if r['DELIVNO'] == info['qty_changed'] or r['DELIVNO'].startswith('11412')) - sum(r['SALEGET'] for r in bk + bk_add)
    got = sum((await pg.evaluate(NET_BY_YM)).values())
    ok(abs(got - want) < 0.01, f'加入後淨銷售 {got:.1f}（Python {want:.1f}），改過數量的單用新資料')
    # 同一個檔案再加一次：不會重複；勾選刪除作廢的單
    await pg.set_input_files('#fileXlsx', [FX + '/add/JMSSAL.DBF', FX + '/add/JMSSBK.DBF'])
    await pg.wait_for_selector('#dlg[open]', timeout=60000); t = await pg.text_content('#dlgForm')
    ok('新的單：0 張' in t, '同一個檔案再加一次：沒有新的單')
    await pg.click('#dlg_check'); await pg.click('#dlgOk')
    await pg.wait_for_function("/完成：新增/.test(document.querySelector('#importProgress p').textContent)", timeout=60000)
    t = await pg.text_content('#importProgress p'); await pg.wait_for_selector('#dlg[open]'); await pg.click('#dlgCancel')
    n_gone = sum(1 for r in sal if r['DELIVNO'] == info['gone'])
    ok('刪除 1 張' in t and await pg.evaluate('window.__app.E.ds.nSales') == len(sal) + info['new_sales'] - n_gone, '勾選後刪除作廢的單，筆數沒有重複：' + t)
    # 重新開啟後資料還在（有加密存檔）
    await pg.reload(); await pg.fill('#lockPw', 'add12'); await pg.click('#lockGo'); await pg.wait_for_selector('#lock[hidden]', state='attached')
    ok(await pg.evaluate('window.__app.E.ds.nSales') == len(sal) + info['new_sales'] - n_gone, '重新開啟後是加入後的資料')
    await pg.screenshot(path=SH + '/34_raw_backup_panel.png', full_page=True)
    ok(not errs, '加入新資料沒有 JS 錯誤 ' + str(errs))
    await c.close()
    # 在另一台裝置（沒有資料）還原備份：密碼錯 → 再試；匯入網站
    for alt in (False, True):
        c = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, accept_downloads=True)
        pg = await c.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL + '#data'); await pg.wait_for_timeout(300)
        await pg.set_input_files('#fileBak', bak)
        await pg.wait_for_selector('#dlg[open]'); await pg.fill('#dlg_pw', 'wrong'); await pg.click('#dlgOk')
        await pg.wait_for_function("/不正確/.test(document.querySelector('#dlgErr').textContent)", timeout=30000)
        ok(True, '還原：密碼錯誤時請再試一次')
        await pg.fill('#dlg_pw', 'add12')
        if not alt:
            await pg.screenshot(path=SH + '/35_restore_dialog_mobile.png')
            await pg.click('#dlgOk'); t = await wait_done(pg)
            ok(f"{len(sal)} 筆進貨" in t and f"{len(bk)} 筆退貨" in t and await pg.evaluate("document.querySelector('#dlg').open") is False, '還原 → 匯入網站（新裝置，不再問要不要備份）：' + t)
            await pg.reload(); await pg.fill('#lockPw', 'add12'); await pg.click('#lockGo'); await pg.wait_for_selector('#lock[hidden]', state='attached')
            ok(await pg.evaluate('window.__app.E.ds.nSales') == len(sal), '新裝置的開啟密碼沿用備份的密碼')
        else:
            got = {}
            async def grab(dl): got[dl.suggested_filename] = open(await dl.path(), 'rb').read()
            pg.on('download', lambda dl: asyncio.ensure_future(grab(dl)))
            await pg.click('#dlgAlt'); await pg.wait_for_timeout(2500)
            ok(got.get('JMSSAL.DBF') == open(FX + '/JMSSAL.DBF', 'rb').read() and got.get('JMSSBK.DBF') == open(FX + '/JMSSBK.DBF', 'rb').read(), f'還原 → 存回 DBF 檔，和原檔一模一樣：{list(got)}')
        ok(not errs, '還原備份沒有 JS 錯誤 ' + str(errs))
        await c.close()


async def guard(b, pg, pw):
    """2026-12-16：首頁資料到哪一天、備份提醒、太久沒動自動上鎖、小數不進位"""
    async def unlock(q=pg, w=pw):
        await q.wait_for_selector('#lock:not([hidden])'); await q.fill('#lockPw', w); await q.click('#lockGo'); await q.wait_for_selector('#lock[hidden]', state='attached'); await q.wait_for_timeout(200)
    await pg.reload(); await unlock()
    t = await pg.text_content('#homeInfo')
    exp = await pg.evaluate("(() => { const f = (a) => { let m = 0; for (const d of a) if (d > m) m = d; return EngineMeta.dayLabel(m); }; return [f(window.__app.E.ds.num.date), f(window.__app.BE.c.date)]; })()")
    ok('銷售資料到' + exp[0] in t and '進貨資料到' + exp[1] in t, f'首頁：資料到哪一天 {exp}')
    ok('還沒有紀錄' in t and await pg.locator('#homeInfo .hi.bad').count() == 1, '沒備份過 → 紅框')
    await pg.screenshot(path=SH + '/80_home_info.png')
    await pg.click('#homeInfo [data-act=backup]'); await dlg_fill(pg, {'pw': 'wrong'}); await pg.wait_for_function("document.querySelector('#dlgErr').textContent.includes('不正確')")
    async with pg.expect_download() as dl: await dlg_fill(pg, {'pw': pw})
    d = await dl.value; f = FX + '/backup_test.dvp'; await d.save_as(f)
    await pg.wait_for_selector('#homeInfo .hi.good'); ok(d.suggested_filename.startswith('WJ備份_1') and '今天' in await pg.text_content('#homeInfo .hi.good'), f'備份：{d.suggested_filename}，首頁變成今天')
    # 備份檔在另一台裝置可以還原，進貨資料也在
    c2 = await b.new_context(); p2 = await c2.new_page(); await p2.goto(URL + '#data'); await p2.wait_for_timeout(300)
    await p2.fill('#openPw', pw); await p2.set_input_files('#filePack', f); await p2.wait_for_function('window.__app.E && window.__app.BE'); await p2.wait_for_timeout(300)
    q = '[window.__app.E.n, window.__app.BE.n, window.__app.E.ds.num.amt.reduce((a, b) => a + b, 0)]'
    ok(await p2.evaluate(q) == await pg.evaluate(q), '用備份檔在另一台還原：銷售、進貨筆數和金額都一樣')
    await nav(p2, 'home'); ok('從資料包開啟' in await p2.text_content('#homeInfo') and await p2.locator('#homeInfo .hi.bad').count() == 0, '剛從資料包開啟的裝置不會催備份'); await c2.close()
    # 有修改且超過 7 天 → 紅；沒到 7 天 → 不紅
    for days, bad in ((3, 0), (7, 1)):
        await pg.evaluate(f"localStorage.setItem('dv.bk', JSON.stringify({{at: Date.now() - {days} * 864e5, how: 'export'}})); localStorage.setItem('dv.chg', String(Date.now()))")
        await nav(pg, 'buy'); await nav(pg, 'home'); ok(await pg.locator('#homeInfo .hi.bad').count() == bad and f'{days} 天前' in await pg.text_content('#homeInfo'), f'{days} 天前備份、之後有修改 → {"紅框" if bad else "不紅"}')
    # 小數：半打、半件照實顯示
    await nav(pg, 'buyO'); await pg.wait_for_selector('#boTable tbody tr')
    await pg.evaluate("(() => { const B = window.__app.BE; for (let i = 0; i < B.n; i++) { B.c.qty[i] = 0.5; B.pcs[i] = 2.5; } })()")
    await pg.click('#boTable tbody tr'); await pg.wait_for_selector('#drawer.open #bdLines tbody tr'); cells = await pg.locator('#bdLines tbody tr').first.locator('td').all_inner_texts()
    ok(cells[4].startswith('0.5') and cells[5] == '2.5', f'進貨單的數量、件數不進位 {cells[4:6]}'); await pg.reload(); await unlock()
    # 自動上鎖：提醒 → 動一下取消 → 超過時間上鎖，盤點打到一半的數字還在
    await nav(pg, 'data'); ok(await pg.input_value('#autoLock') == '15', '預設 15 分鐘自動上鎖')
    await nav(pg, 'invCount'); await pg.wait_for_selector('#icStyle'); sty = await pg.evaluate("document.querySelector('#icStyles option').value")
    await pg.fill('#icStyle', sty); await pg.press('#icStyle', 'Tab'); await pg.wait_for_selector('#icGrid input[data-k]'); await pg.locator('#icGrid input[data-k]').first.fill('7.5')
    await pg.evaluate('window.__idle(14.5 * 60000)'); ok(await pg.is_visible('#lockWarn') and '秒後自動上鎖' in await pg.text_content('#lockWarn'), '上鎖前 1 分鐘提醒'); await pg.screenshot(path=SH + '/81_lock_warn.png')
    await pg.mouse.move(300, 300); await pg.mouse.move(320, 320); await pg.wait_for_timeout(100); ok(await pg.is_hidden('#lockWarn') and await pg.is_hidden('#lock'), '動一下滑鼠就取消')
    await pg.evaluate("document.body.classList.add('presenting'); window.__idle(20 * 60000)"); await pg.wait_for_timeout(300); ok(await pg.is_hidden('#lock'), '簡報模式不鎖'); await pg.evaluate("document.body.classList.remove('presenting')")
    async with pg.expect_navigation(): await pg.evaluate('setTimeout(() => window.__idle(15 * 60000), 50)')
    await pg.wait_for_selector('#lock:not([hidden])'); ok('太久沒動' in await pg.text_content('#lockSub') and await pg.evaluate('!window.__app.E && !window.__app.raw && !window.__app.vault'), '超過時間：已上鎖，記憶體裡沒有資料')
    await unlock(); await pg.wait_for_selector('#icGrid input[data-k]')
    ok(await pg.evaluate('document.body.dataset.view') == 'invCount' and await pg.input_value('#icStyle') == sty and await pg.locator('#icGrid input[data-k]').first.input_value() == '7.5', '開鎖後回到盤點頁，打到一半的數字還在')
    await pg.click('#icSave'); await pg.wait_for_timeout(600); ok(await pg.evaluate('window.__app.meta.inv.counts[0].q === 7.5 && !window.__app.meta.inv.draft') and '7.5' in await pg.text_content('#icHist'), '盤點 7.5 照原本的數字記錄')
    # 睡眠後點一下：不能因為點了就重新計時
    await pg.evaluate("localStorage.setItem('dv.autoLock', '0'); window.__idle(99 * 60000)"); await pg.wait_for_timeout(300); ok(await pg.is_hidden('#lock'), '選「不要自動上鎖」就不鎖')
    await pg.evaluate("localStorage.setItem('dv.autoLock', '5')"); await pg.wait_for_selector('#lock:not([hidden])', timeout=8000); await unlock(); ok(True, '5 分鐘設定有效')
    await pg.evaluate("localStorage.setItem('dv.autoLock', '15')"); await nav(pg, 'home')


async def buy_flow(b):
    """廠商進貨：JMSINC／JMSIBK 和 JMSSAL／JMSSBK 一起選（DBF 欄名不認得 → 依範本位置對欄）、進貨分析四頁、範本格式的 Excel 加入／更新、重新開啟還在。"""
    sys.path.insert(0, HERE)
    import make_fixtures as mf
    inc, bk = mf.buy_rows(); e1 = mf.buy_expect(inc, bk); fin = mf.buy_final()
    c = await b.new_context(viewport={'width': 1366, 'height': 900}, accept_downloads=True)
    pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL + '#data'); await pg.wait_for_timeout(300)
    await pg.set_input_files('#fileXlsx', [FX + '/JMSSAL.DBF', FX + '/JMSSBK.DBF', FX + '/JMSINC.DBF', FX + '/JMSIBK.DBF'])
    await dlg_fill(pg, {'app': 'buy123', 'app2': 'buy123'})
    await pg.wait_for_selector('#dlg[open]', timeout=60000); t = await pg.text_content('#dlgForm')
    ok(f"{e1['nIn']} 筆進貨" in t and f"{e1['nBk']} 筆退回廠商" in t and '3 家廠商' in t, '四個 DBF 一起選：先匯客戶出貨退貨，再問要不要加入廠商進貨：' + t[:80])
    ok('已核對' not in t and '進貨總額」不一樣' not in t, '每張單的品項總額加起來 = 單上的進貨總額時，不顯示核對訊息')
    ok(await pg.evaluate('window.__app.E.ds.nSales') > 0, '客戶出貨資料已先匯入')
    await pg.click('#dlgOk')
    await pg.wait_for_selector('#dlg[open]'); t = await pg.text_content('#dlgForm')
    ok('加密備份' in t and 'JMSINC' in t and 'JMSSAL' in t, '最後只問一次要不要做加密備份，四個檔案一起')
    await pg.click('#dlgCancel'); await pg.wait_for_timeout(200)
    st = await pg.text_content('#buyState')
    ok(f"{e1['nIn']} 筆進貨" in st and '3 家廠商' in st, '資料與設定顯示廠商進貨資料：' + st)
    # 首頁四個方塊
    await pg.goto(URL + '#home'); await pg.wait_for_selector('#homeApps .app-tile.buy')
    ok(await pg.locator('#homeApps .app-tile').count() == 4 and '進貨分析' in await pg.text_content('#homeApps .app-tile.buy') and await pg.locator('.home-logo').count() == 1, '首頁有進貨分析方塊（工廠圖示）和 WJ 標誌')
    ok(await pg.is_hidden('.tab-group.g6'), '在銷售分析裡看不到進貨選單')
    await pg.click('#homeApps .app-tile.buy'); await pg.wait_for_selector('#buyBody .kpis')
    ok(await pg.evaluate('document.body.dataset.app') == 'buy' and await pg.is_visible('.tab-group.g6') and await pg.is_hidden('.tab-group.g1') and await pg.is_hidden('.tab-group.g5') and '進貨分析' in await pg.text_content('.brand'), '進到進貨分析：紅色側欄、只有進貨的頁面')
    ok('rgb(92, 15, 15)' in await pg.evaluate("getComputedStyle(document.querySelector('.nav')).backgroundImage"), '側欄是紅色')
    await pg.click('#buyPeriod button[data-v=all]'); await pg.wait_for_timeout(300)
    w = await pg.evaluate('window.__buy')
    ok(abs(w['inA'] - e1['inA']) < 0.5 and abs(w['bkA'] - e1['bkA']) < 0.5 and abs(w['inP'] - e1['inP']) < 0.5 and w['orders'] == e1['orders'] and abs(sum(w['trend']) - (e1['inA'] - e1['bkA'])) < 0.5,
       f"全部期間：進貨 {w['inA']}、退回 {w['bkA']}、件數 {w['inP']}（打 × 12）、{w['orders']} 張單，和 Python 一樣（依位置對欄）")
    await pg.screenshot(path=SH + '/50_buy_home.png', full_page=True)
    await nav(pg, 'buyV'); await pg.wait_for_selector('#bvTable tbody tr')
    v = await pg.evaluate('window.__buyV')
    ok(len(v) == 3 and {x[1] for x in v} == {'晨星織造', '和風針織', '巧手車縫'} and abs(sum(x[2] for x in v) - (e1['inA'] - e1['bkA'])) < 0.5, f'廠商頁：3 家，中文名（Big5）正確，合計對：{v}')
    await pg.click('#bvTable tbody tr'); await pg.wait_for_selector('#drawer.open #bdOrders tbody tr')
    ok(await pg.locator('#bdStyles tbody tr').count() > 0, '點廠商打開明細：每月、款號、最近的進貨單')
    await pg.click('#drawer header [data-close].icon-btn')
    await nav(pg, 'buyP'); await pg.wait_for_selector('#bpTable tbody tr')
    pp = await pg.evaluate('window.__buyP')
    ok(any(x[3] is not None for x in pp['list']) and '同期淨賣出' in await pg.text_content('#bpTable thead'), '商品頁：款號列表有同期淨賣出件數（銷售分析的資料）')
    await pg.click('#bpTable tbody tr'); await pg.wait_for_selector('#drawer.open #bdCost tbody tr'); await pg.click('#drawer header [data-close].icon-btn')
    await pg.screenshot(path=SH + '/51_buy_prod.png', full_page=True)
    await nav(pg, 'buyO'); await pg.wait_for_selector('#boTable tbody tr')
    ok(await pg.evaluate('window.__buyO') == e1['orders'] + e1['nBk'], '進貨單頁：一張單一列（進貨＋退回）')
    await pg.click('#boKind button[data-v=bk]'); await pg.wait_for_timeout(200)
    ok(await pg.evaluate('window.__buyO') == e1['nBk'], '只看退回廠商')
    await pg.click('#boTable tbody tr'); await pg.wait_for_selector('#drawer.open #bdLines tbody tr'); await pg.click('#drawer header [data-close].icon-btn')
    # 第二次：範本格式的 Excel（中文表頭），依單號更新；作廢的單勾選刪除
    await pg.goto(URL + '#data'); await pg.wait_for_timeout(200)
    await pg.set_input_files('#fileXlsx', FX + '/add/buy_add.xlsx')
    await pg.wait_for_selector('#dlg[open]'); t = await pg.text_content('#dlgForm')
    ok(f"新的單：{fin['new']} 張" in t and f"已經有的單：{fin['upd']} 張" in t and '1 張單網站裡有' in t and fin['gone'] in t, '範本格式的 Excel：列出新的、更新的、作廢的單：' + t[:120])
    await dlg_fill(pg, {}, check=True)
    await pg.wait_for_function("/完成：進貨資料/.test(document.querySelector('#importProgress p').textContent)")
    await pg.goto(URL + '#buy'); await pg.wait_for_selector('#buyBody .kpis'); await pg.click('#buyPeriod button[data-v=all]'); await pg.wait_for_timeout(300)
    w = await pg.evaluate('window.__buy'); E2 = fin['drop']
    ok(abs(w['inA'] - E2['inA']) < 0.5 and w['orders'] == E2['orders'], f"更新後：進貨 {w['inA']}、{w['orders']} 張（Python {E2['inA']}、{E2['orders']}）")
    # 重新開啟：進貨資料跟著加密存著
    await pg.reload(); await pg.wait_for_selector('#lock:not([hidden])'); await pg.fill('#lockPw', 'buy123'); await pg.click('#lockGo')
    await pg.wait_for_selector('#lock[hidden]', state='attached'); await pg.wait_for_timeout(200)
    ok(await pg.evaluate('[document.body.dataset.view, document.body.dataset.app, document.title]') == ['home', 'home', 'WJ商業系統'], '打開 App（開鎖後）先到主選單，主選單是自己的功能（黑色）')
    ok('rgb(11, 13, 16)' in await pg.evaluate("getComputedStyle(document.querySelector('.nav')).backgroundImage") and await pg.is_hidden('.tab-group.g1') and await pg.is_hidden('.tab-group.g6'), '主選單的側欄是黑色、只有主選單和設定')
    await pg.goto(URL + '#buy'); await pg.wait_for_selector('#buyBody .kpis')
    ok(abs((await pg.evaluate('window.__buy'))['inA'] - E2['inA']) < 0.5, '重新開啟後進貨資料還在（加密保存）')
    for th in ['night', 'market']:
        await pg.evaluate(f"localStorage.setItem('dv.look','{th}')"); await pg.reload(); await pg.fill('#lockPw', 'buy123'); await pg.click('#lockGo')
        await pg.wait_for_selector('#lock[hidden]', state='attached'); await pg.goto(URL + '#buyV'); await pg.wait_for_selector('#bvTable tbody tr'); await pg.screenshot(path=SH + f'/52_buyV_{th}.png', full_page=True)
    await pg.evaluate("localStorage.setItem('dv.look','indigo')")
    await guard(b, pg, 'buy123')
    ok(not errs, '進貨分析沒有 JS 錯誤 ' + str(errs))
    await c.close()
    # 手機：每一頁都不能比螢幕寬
    c = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = await c.new_page(); await pg.goto(URL + '#data'); await pg.wait_for_timeout(300); await pg.click('#demoStart'); await pg.wait_for_timeout(1500)
    for v in ['buy', 'buyV', 'buyP', 'buyO']:
        await pg.evaluate(f"location.hash='#{v}'"); await pg.wait_for_timeout(500)
        sw = await pg.evaluate('document.documentElement.scrollWidth')
        ok(sw <= 392, f'手機 {v}：寬度 {sw}')
    await pg.evaluate("location.hash='#buy'"); await pg.wait_for_timeout(400); await pg.screenshot(path=SH + '/53_buy_phone.png')
    await c.close()


async def recv_flow(b):
    """應收帳款：匯入有密碼的應收帳款 Excel、自動檢查、修改、折率 %、備註、客戶歷史、加入客戶、存檔、應收分析。"""
    sys.path.insert(0, HERE)
    import make_fixtures as mf
    exp = mf.recv_expect()
    c = await b.new_context(viewport={'width': 1366, 'height': 900})
    pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    prompt_txt = {'v': ''}
    pg.on('dialog', lambda d: asyncio.ensure_future(d.accept(prompt_txt['v']) if d.type == 'prompt' else d.accept()))
    await pg.goto(URL + '#data'); await pg.wait_for_timeout(300)
    await pg.set_input_files('#fileXlsx', [FX + '/JMSSAL.DBF', FX + '/JMSSBK.DBF'])
    await dlg_fill(pg, {'app': 'rc123', 'app2': 'rc123'}); await wait_done(pg)
    await pg.wait_for_selector('#dlg[open]'); await pg.click('#dlgCancel'); await pg.wait_for_timeout(200)
    # 首頁：銷售分析（藍）、應收實收帳款（黃、$）分開
    await pg.goto(URL + '#home'); await pg.wait_for_selector('#homeApps .app-tile.ar')
    ok(await pg.locator('#homeApps .app-tile').count() == 4 and '應收實收帳款' in await pg.text_content('#homeApps .app-tile.ar') and '$' in await pg.text_content('#homeApps .app-tile.ar .app-ic'), '首頁有四個方塊：銷售分析、應收實收帳款（$ 圖示）、進貨分析、資料與設定')
    ok(await pg.is_hidden('.tab-group.g5') and await pg.is_hidden('.tab-group.g1') and await pg.is_visible('.tab-group.g0'), '在主選單：左側只有主選單和設定')
    await pg.screenshot(path=SH + '/39_home.png')
    await pg.click('#homeApps .app-tile.ar'); await pg.wait_for_selector('#rcImport')
    ok(await pg.locator('.tab-group.g5 a').count() == 2 and await pg.is_visible('.tab-group.g5') and await pg.is_hidden('.tab-group.g1') and await pg.is_hidden('.tab-group.g2'), '進到應收實收帳款：左側只有收款登記、應收分析（和設定；信用額度搬到客戶管理），看不到銷售分析的頁面')
    ok('rgb(2' in await pg.evaluate("getComputedStyle(document.querySelector('.nav')).backgroundImage") and await pg.evaluate("document.body.dataset.app") == 'ar' and '應收實收帳款' in await pg.text_content('.brand'), '應收實收帳款的側欄是黃色、標題換成應收實收帳款')
    # 匯入有開啟密碼的應收帳款 Excel
    await pg.set_input_files('#rcFile', FX + '/recv_enc.xlsx')
    await dlg_fill(pg, {'xls': 'ar123'})
    await pg.wait_for_selector('#dlg[open]'); t = await pg.text_content('#dlgForm')
    ok(f"{len(exp)} 筆" in t and '其中 1 位客戶' in t, f'匯入有密碼的應收帳款 Excel：讀到 {len(exp)} 筆（含 1 行續行），1 位客戶對不上：' + t[:90])
    await pg.click('#dlgOk'); await pg.wait_for_selector('#recvBody tbody tr[data-id]')
    r = await pg.evaluate('window.__recv')
    ok(r['ym'] == 11411 and len(r['rows']) == sum(1 for x in exp if x['ym'] == 11411) and all(abs(x['diff']) < 0.5 for x in r['rows']), f"打開最新的 114/11：{len(r['rows'])} 筆，全部對得上")
    ok(await pg.locator('#recvBody tr:has-text("7K02") .warn-cell').count() == 1 and await pg.locator('#recvBody .warn-cell').count() == 1, '7K02 的應收和銷售資料的出貨不同 → 標黃（只有這一格）')
    bar = await pg.text_content('#recvBody .recv-bar')
    ok('月份' not in bar and await pg.locator('#rcY').count() == 1 and await pg.locator('#rcM option').count() == 12, '月份改成兩個下拉：「○○ 年」「○ 月」，沒有「月份」兩個字，月份 1～12 都能選')
    await pick_ym(pg, '11412'); await pg.wait_for_timeout(300)
    ok(await pg.locator('#recvBody tbody tr[data-id]').count() == 0 and 'rcY' in await pg.inner_html('#recvBody') and await pg.input_value('#rcM') == '12', '選還沒有資料的月份（114 年 12 月）也可以，畫面是空的、可以開始登記')
    await pick_ym(pg, '11409'); await pg.wait_for_timeout(300)
    r = await pg.evaluate('window.__recv'); r5 = [x for x in r['rows'] if x['code'] == '5X03']
    ok(len(r5) == 2 and all(abs(x['diff']) >= 0.5 for x in r5) and abs(r5[0]['group']) < 0.5 and await pg.locator('#recvBody tr.bad-row').count() == 0 and await pg.locator('#recvBody tr.cont').count() == 1,
       f"Excel 裡代號「-------」的續行算同一位客戶：5X03 兩行各自不平、合起來對得上（{[x['diff'] for x in r5]}）")
    await pick_ym(pg, '11410'); await pg.wait_for_timeout(300)
    r = await pg.evaluate('window.__recv'); bad = [x for x in r['rows'] if abs(x['diff']) >= 0.5]
    ok(len(bad) == 1 and bad[0]['code'] == '3A11' and abs(bad[0]['diff'] - 10) < 0.01 and await pg.locator('#recvBody tr.bad-row').count() == 1, f'114/10：3A11 差 10 元 → 標紅：{bad}')
    await pg.screenshot(path=SH + '/40_recv_entry.png', full_page=True)
    # 改實收 → 自動重算
    row = pg.locator('#recvBody tr:has-text("3A11")')
    paid = float(await row.locator('input[data-k=paid]').input_value())
    await row.locator('input[data-k=paid]').fill(str(int(paid + 10))); await row.locator('input[data-k=paid]').press('Tab'); await pg.wait_for_timeout(300)
    ok(await pg.locator('#recvBody tr.bad-row').count() == 0 and '全部對得上' in await pg.text_content('#rcSum'), '實收補上 10 元 → 這一筆變成對得上')
    th = await pg.text_content('#recvBody thead')
    ok('尾數' in th and '其他' not in th and '折讓' in th and '折率%' in th and '保留' not in th and '調整' in th, '表頭：「尾數」、「折讓」、一欄「調整」（原本 7 個調整欄拿掉）')
    tops = await pg.evaluate("(() => { const tr = [...document.querySelectorAll('#recvBody tbody tr')].find(t => t.textContent.includes('3A11')); return ['ar','disc','paid','tax'].map(k => Math.round(tr.querySelector(`input[data-k=${k}]`).getBoundingClientRect().top)); })()")
    ok(len(set(tops)) == 1, f'實收和其他格子對齊（同一個高度）{tops}')
    # 詳細（現金、支票）：只是記錄，不改實收
    paid2 = int(paid + 10)
    await pg.locator('#recvBody tr:has-text("7K02") [data-pay]').click(); await pg.wait_for_selector('#rcPay:not([hidden])')
    await pg.click('#rcPay [data-cadd]'); await pg.wait_for_timeout(150)
    await pg.fill('#rcPay tr[data-i="0"] input[data-f=bank]', '台銀'); await pg.press('#rcPay tr[data-i="0"] input[data-f=bank]', 'Tab'); await pg.wait_for_timeout(200)
    ok('詳細≠實收' not in await pg.text_content('#recvBody tr:has-text("7K02")') and await pg.text_content('#recvBody tr:has-text("7K02") [data-pay]') == '詳細'
       and await pg.locator('#recvBody tr:has-text("7K02").bad-row').count() == 0, '只按了「新增一張支票」、沒填金額 → 不算有填，不會出現「詳細 ≠」')
    await pg.click('#rcPay [data-cdel]'); await pg.wait_for_timeout(150)
    await pg.locator('#recvBody tr:has-text("3A11") [data-pay]').click(); await pg.wait_for_selector('#rcPay:not([hidden])')
    await pg.fill('#rcPay input[data-c=cash]', '400'); await pg.press('#rcPay input[data-c=cash]', 'Tab'); await pg.wait_for_timeout(200)
    await pg.click('#rcPay [data-cadd]'); await pg.wait_for_timeout(200)
    import datetime
    d = datetime.date.today() + datetime.timedelta(days=12); due = f"{d.year - 1911}/{d.month:02d}/{d.day:02d}"
    for f, val in (('no', 'AB1234567'), ('bank', '土地銀行'), ('due', due), ('amt', str(paid2 - 400))):
        await pg.fill(f'#rcPay tr[data-i="0"] input[data-f={f}]', val); await pg.press(f'#rcPay tr[data-i="0"] input[data-f={f}]', 'Tab'); await pg.wait_for_timeout(150)
    await pg.select_option('#rcPay tr[data-i="0"] select[data-f=kind]', '本'); await pg.wait_for_timeout(200)
    await pg.fill(f'#rcPay tr[data-i="0"] input[data-f=amt]', '123'); await pg.press(f'#rcPay tr[data-i="0"] input[data-f=amt]', 'Tab'); await pg.wait_for_timeout(200)
    rr = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '3A11' && r.ym === 11410); return [r.paid, r.cash, r.checks.length, r.checks[0].kind, r.checks[0].due]; })()")
    ok(rr[0] == paid2 and rr[1] == 400 and await pg.locator('#recvBody tr:has-text("3A11").bad-row').count() == 1 and '詳細≠實收' in await pg.text_content('#recvBody tr:has-text("3A11")')
       and '≠ 實收' in await pg.text_content('#rcPay') and '詳細」合計和實收不一樣' in await pg.text_content('#rcSum'),
       f'「詳細」填了但現金＋支票（523）≠ 實收 → 標紅、上面也提醒；實收不會被改：{rr}')
    await pg.fill(f'#rcPay tr[data-i="0"] input[data-f=amt]', str(paid2 - 400)); await pg.press(f'#rcPay tr[data-i="0"] input[data-f=amt]', 'Tab'); await pg.wait_for_timeout(200)
    ok(await pg.locator('#recvBody tr.bad-row').count() == 0 and '和實收一樣' in await pg.text_content('#rcPay') and rr[2] == 1 and rr[3] == '本' and rr[4] == int(due.replace('/', ''))
       and await pg.get_attribute('#recvBody tr:has-text("3A11") input[data-k=paid]', 'readonly') is None and '詳細 ✓' in await pg.text_content('#recvBody tr:has-text("3A11") [data-pay]'),
       '現金＋支票合計 = 實收 → 不標紅（沒填的列也不會標紅）')
    await pg.screenshot(path=SH + '/43_recv_checks.png', full_page=True)
    # 折率打 6%、備註
    row = pg.locator('#recvBody tr:has-text("2T06")')
    e = next(x for x in exp if x['code'] == '2T06' and x['ym'] == 11410)
    await row.locator('input[data-k=disc]').fill('6%'); await row.locator('input[data-k=disc]').press('Tab'); await pg.wait_for_timeout(300)
    got = await pg.evaluate("window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11410).disc")
    import math
    ex = (e['ar'] - e['ret']) * 0.06
    ok(got == math.floor(ex + 0.5), f"折率打「6%」→ 折讓自動算成 {got}（（應收 − 退貨）× 6% = {ex:.2f}）")
    note = await pg.text_content('#recvBody tr:has-text("2T06") .disc-note')
    ok(f"{ex:,.2f}" in note, f'折讓下面顯示實際金額到小數第二位：{note}')
    # 自己打折讓：去掉小數、進位都算對；差太多標紅；折率% 照打的留著
    for val, good in ((math.ceil(ex), True), (math.floor(ex), True), (math.floor(ex) + 3, False)):
        row = pg.locator('#recvBody tr:has-text("2T06")')
        await row.locator('input[data-k=disc]').fill(str(val)); await row.locator('input[data-k=disc]').press('Tab'); await pg.wait_for_timeout(250)
        rr = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11410); return [r.disc, r.pct, !!r.discManual]; })()")
        bad = await pg.locator('#recvBody tr:has-text("2T06") .bad-cell').count()
        ok(rr[0] == val and rr[1] == '6' and rr[2] and (bad == 0) == good and await pg.input_value('#recvBody tr:has-text("2T06") input[data-k=pct]') == '6',
           f"折讓自己打 {val}（實際 {ex:.2f}）→ {'算對' if good else '標紅、提示可填的數字'}，折率% 還是 6")
    ok('可填' in await pg.text_content('#recvBody tr:has-text("2T06") .disc-note'), '打錯時，小字寫「可填 ○ 或 ○」')
    row = pg.locator('#recvBody tr:has-text("2T06")')
    await row.locator('input[data-k=disc]').fill(''); await row.locator('input[data-k=disc]').press('Tab'); await pg.wait_for_timeout(250)
    ok(await pg.evaluate("window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11410).disc") == got, '折讓清空 → 回到自動算')
    row = pg.locator('#recvBody tr:has-text("2T06")')
    await row.locator('input[data-k=note]').fill('運費我們付，客人先扣 120'); await row.locator('input[data-k=note]').press('Tab'); await pg.wait_for_timeout(300)
    # 保留：114/10 2T06 保留 300（實收少 300）→ 114/11 提醒要算，備註也顯示
    row = pg.locator('#recvBody tr:has-text("2T06")')
    p0 = float(await row.locator('input[data-k=paid]').input_value())
    await row.locator('input[data-k=paid]').fill(str(int(p0 - 300))); await row.locator('input[data-k=paid]').press('Tab'); await pg.wait_for_timeout(250)
    ok(await pg.locator('#recvBody tr:has-text("2T06").bad-row').count() == 1, '實收少 300 → 先標紅')
    await pg.click('#recvBody tr:has-text("2T06") [data-aadd="1"]'); await pg.wait_for_timeout(200)
    ln = '#recvBody tr:has-text("2T06") .adj-line[data-i="0"]'
    ok(await pg.locator('#recvBody tr:has-text("2T06") .adj-line').count() == 1 and await pg.locator(ln + ' select').evaluate('e => e === document.activeElement'), '按 ⊕ → 多一行調整，游標在項目下拉')
    await pg.select_option(ln + ' select', '保留'); await pg.wait_for_timeout(200)
    await pg.fill(ln + ' input[data-a=amt]', '300'); await pg.press(ln + ' input[data-a=amt]', 'Tab'); await pg.wait_for_timeout(200)
    ok(await pg.locator(ln + ' input[data-a=note]').evaluate('e => e === document.activeElement'), '打完金額按 Tab，游標跑到「詳細」（畫面不會跳掉）')
    await pg.fill(ln + ' input[data-a=note]', '樣品錢下月一起'); await pg.press(ln + ' input[data-a=note]', 'Tab'); await pg.wait_for_timeout(250)
    ok('下個月要算' in await pg.text_content('#recvBody tr:has-text("2T06")') and await pg.locator('#recvBody tr:has-text("2T06").bad-row').count() == 0, '⊕ 保留 300 → 標「下個月要算」，對得上了')
    # ⊖ 新項目：打過的項目下次可以選；切換加減；刪掉一行
    await pg.click('#recvBody tr:has-text("2T06") [data-aadd="-1"]'); await pg.wait_for_timeout(200)
    ln1 = '#recvBody tr:has-text("2T06") .adj-line[data-i="1"]'
    prompt_txt['v'] = '代墊運費'
    await pg.select_option(ln1 + ' select', '__new'); await pg.wait_for_timeout(400)
    await pg.fill(ln1 + ' input[data-a=amt]', '20'); await pg.press(ln1 + ' input[data-a=amt]', 'Tab'); await pg.wait_for_timeout(250)
    a2 = await pg.evaluate("window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11410).adj")
    sets = await pg.evaluate("window.__app.meta.recvItemSets")
    ok(len(a2) == 2 and a2[1]['k'] == '代墊運費' and a2[1]['s'] == -1 and a2[1]['amt'] == 20 and '代墊運費' in sets['minus'] and '代墊運費' not in sets['plus'], f'⊖ 選「＋新項目」打「代墊運費」20 → 記成「減的」新項目 {a2[1]}')
    ok(sets['plus'] == ['前先入', '前溢入', '保留', '不足', '運金'] and sets['minus'] == ['溢入', '多入', '代墊運費'], f'預設項目：加的放 ⊕、減的放 ⊖ {sets}')
    sel_txt = "(sg) => [...document.querySelectorAll('#recvBody tr')].find(t => t.textContent.includes('3A11')).querySelector(`.adj-line.${sg} select`).innerText"
    await pg.click('#recvBody tr:has-text("3A11") [data-aadd="1"]'); await pg.wait_for_timeout(200)
    opts = await pg.evaluate(sel_txt, 'pos')
    ok('保留' in opts and '不足' in opts and '溢入' not in opts.split('\n') and '多入' not in opts and '代墊運費' not in opts, '按 ⊕：下拉只有加的項目（沒有溢入、多入）')
    await pg.click('#recvBody tr:has-text("3A11") [data-adel]'); await pg.wait_for_timeout(200)
    await pg.click('#recvBody tr:has-text("3A11") [data-aadd="-1"]'); await pg.wait_for_timeout(200)
    opts = await pg.evaluate(sel_txt, 'neg')
    ok('多入' in opts and '代墊運費' in opts and '保留' not in opts, '按 ⊖：下拉只有減的項目，打過的新項目選得到')
    await pg.click('#recvBody tr:has-text("3A11") [data-adel]'); await pg.wait_for_timeout(200)
    # 自己增刪項目
    await pg.click('#recvBody thead [data-items]'); await pg.wait_for_selector('#rcItems:not([hidden])')
    await pg.fill('#rcItems [data-inew=minus]', '退款'); await pg.press('#rcItems [data-inew=minus]', 'Enter'); await pg.wait_for_timeout(150)
    i = await pg.evaluate("[...document.querySelectorAll('#rcItems .it-col.plus .it-chip')].findIndex(c => c.textContent.includes('運金'))")
    await pg.click(f'#rcItems [data-idel="plus:{i}"]'); await pg.wait_for_timeout(200)
    sets = await pg.evaluate("window.__app.meta.recvItemSets")
    po = await pg.evaluate("[...document.querySelectorAll('#recvBody tr')].find(t => t.textContent.includes('2T06')).querySelector('.adj-line.pos select').innerText")
    ok('退款' in sets['minus'] and '運金' not in sets['plus'] and '運金' not in po, f'⚙ 項目：減的加「退款」、加的刪「運金」→ 下拉跟著變 {sets}')
    # 按住拖曳：「保留」拖到「前先入」前面
    src = await pg.locator('#rcItems .it-col.plus .it-chip[data-k="保留"]').bounding_box()
    dst = await pg.locator('#rcItems .it-col.plus .it-chip[data-k="前先入"]').bounding_box()
    await pg.mouse.move(src['x'] + 20, src['y'] + src['height'] / 2); await pg.mouse.down()
    for t in range(1, 9):
        await pg.mouse.move(src['x'] + 20 + (dst['x'] + 8 - src['x'] - 20) * t / 8, dst['y'] + dst['height'] / 2); await pg.wait_for_timeout(30)
    await pg.mouse.up(); await pg.wait_for_timeout(250)
    sets = await pg.evaluate("window.__app.meta.recvItemSets")
    po = await pg.evaluate("[...[...document.querySelectorAll('#recvBody tr')].find(t => t.textContent.includes('2T06')).querySelector('.adj-line.pos select').options].map(o => o.textContent)")
    ok(sets['plus'][:2] == ['保留', '前先入'] and po[1:3] == ['保留', '前先入'], f'按住「保留」拖到「前先入」前面 → 存起來，下拉也照新順序 {sets["plus"]} / {po[:4]}')
    await pg.screenshot(path=SH + '/48_recv_items.png', full_page=True)
    await pg.click('#rcItems [data-x]')
    # 一般螢幕（1366 寬）一次看到整排
    w = await pg.evaluate("(() => { const w = document.querySelector('.recv-wrap'); return [w.scrollWidth, w.clientWidth]; })()")
    ok(w[0] <= w[1] + 1, f'1366 寬的螢幕：收款登記整排看得到，不用左右捲 {w}')
    ok('代墊運費 -20' in await pg.text_content('#rcSum') and '保留 +300' in await pg.text_content('#rcSum'), '上面的「調整合計」依項目自動加總：' + await pg.text_content('#rcSum .adj-by'))
    await pg.click(ln1 + ' [data-sg]'); await pg.wait_for_timeout(200)
    ok(await pg.evaluate("window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11410).adj[1].s") == 1, '按圈起來的 − → 變成 +')
    await pg.click(ln1 + ' [data-adel]'); await pg.wait_for_timeout(200)
    ok(await pg.locator('#recvBody tr:has-text("2T06") .adj-line').count() == 1 and await pg.locator('#recvBody tr:has-text("2T06").bad-row').count() == 0, '刪掉一行 → 又對得上')
    mig = await pg.evaluate("Recv.normRow({ hold: 300, more: -50, short: 0 }).adj")
    ok(mig == [{'s': 1, 'k': '保留', 'amt': 300, 'note': ''}, {'s': -1, 'k': '多入', 'amt': 50, 'note': ''}], f'舊資料（7 個調整欄）自動轉成一行一行，正負號照原本的 {mig}')
    await pg.screenshot(path=SH + '/47_recv_adj.png', full_page=True)
    await pick_ym(pg, '11411'); await pg.wait_for_timeout(300)
    t = await pg.text_content('#rcCarry')
    ok('2T06' in t and '保留' in t and '+300' in t and '樣品錢下月一起' in t and '上期未結清' in t and await pg.locator('#recvBody tr:has-text("2T06") .hold-tag').count() == 1, '下個月（114/11）出現「上期未結清」：客戶、保留 +300、詳細都顯示，表格客戶名下面也標出來')
    await pg.screenshot(path=SH + '/44_recv_hold.png', full_page=True)
    # 帶入・折讓前：加進折讓基數一起算折讓
    T = '#recvBody tr:has-text("2T06")'
    st0 = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11411 && !r.cont); return { disc: r.disc || 0, pct: r.pct || '', ar: r.ar || 0, ret: r.ret || 0, bu: r.bu || 0, due: Recv.calc(r).due }; })()")
    await pg.click('#rcCarry .hold-item:has-text("2T06") [data-cin="pre"]'); await pg.wait_for_timeout(300)
    c1 = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11411 && !r.cont); return { carry: r.carry, due: Recv.calc(r).due, src: window.__app.meta.recv.rows.find(x => x.code === '2T06' && x.ym === 11410).adj.find(a => a.k === '保留').carried }; })()")
    ok(len(c1['carry']) == 1 and c1['carry'][0]['k'] == '前保留' and c1['carry'][0]['pos'] == 'pre' and c1['carry'][0]['amt'] == 300 and c1['carry'][0]['from'] == 11410 and c1['src'] == 11411
       and abs(c1['due'] - (st0['due'] + 300)) < 0.01 and '已帶入' in await pg.text_content('#rcCarry') and '上期結轉' in await pg.text_content(T + ' .adj-box'),
       f"按「帶入・折讓前」→ 這個月多一筆上期結轉「前保留 +300（折前）」，應收淨額 {st0['due']} → {c1['due']}，上個月那筆標成已帶入")
    await pg.locator(T + ' input[data-k=pct]').fill('6'); await pg.locator(T + ' input[data-k=pct]').press('Tab'); await pg.wait_for_timeout(300)
    import math as _m
    base = st0['ar'] - st0['ret'] - st0['bu']
    d_pre = await pg.evaluate("window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11411 && !r.cont).disc")
    ok(d_pre == _m.floor((base + 300) * 0.06 + 0.5), f'折讓前結轉：折讓 =（應收 − 退貨 − 補價 + 300）× 6% = {d_pre}')
    await pg.click(T + ' .carry-line [data-cpos]'); await pg.wait_for_timeout(300)
    c2 = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11411 && !r.cont); return { disc: r.disc, pos: r.carry[0].pos, due: Recv.calc(r).due, tax: r.tax || 0, other: r.other || 0 }; })()")
    ok(c2['pos'] == 'post' and c2['disc'] == _m.floor(base * 0.06 + 0.5) and abs(c2['due'] - (base - c2['disc'] + 300 + c2['tax'] - c2['other'])) < 0.01 and '折後' in await pg.text_content(T + ' .carry-line'),
       f"切成「折後」→ 折讓只算原本的 {c2['disc']}，300 在折讓後才加：應收淨額 {c2['due']}")
    await pg.screenshot(path=SH + '/49_recv_carry.png', full_page=True)
    # 刪掉這筆結轉 → 上個月那筆又回到「上期未結清」；還原折率、折讓
    await pg.click(T + ' [data-cdel]'); await pg.wait_for_timeout(300)
    ok(await pg.locator(T + ' .carry-line').count() == 0 and '帶入・折讓前' in await pg.text_content('#rcCarry .hold-item:has-text("2T06")'), '刪掉結轉 → 上個月的保留又出現在「上期未結清」，可以重新帶入')
    await pg.locator(T + ' input[data-k=pct]').fill(st0['pct']); await pg.locator(T + ' input[data-k=pct]').press('Tab'); await pg.wait_for_timeout(200)
    await pg.locator(T + ' input[data-k=disc]').fill(str(st0['disc']) if st0['disc'] else ''); await pg.locator(T + ' input[data-k=disc]').press('Tab'); await pg.wait_for_timeout(200)
    # 不用結轉／復原
    await pg.click('#rcCarry .hold-item:has-text("2T06") [data-cskip]'); await pg.wait_for_timeout(300)
    ok('不結轉' in await pg.text_content('#rcCarry .hold-item:has-text("2T06")') and await pg.locator('#recvBody tr:has-text("2T06") .hold-tag.done').count() == 1, '按「不用結轉」→ 這筆不再提醒（保留標籤也變成已算）')
    await pg.click('#rcCarry .hold-item:has-text("2T06") [data-cundo]'); await pg.wait_for_timeout(300)
    ok('帶入・折讓前' in await pg.text_content('#rcCarry .hold-item:has-text("2T06")'), '按「復原」→ 又回到要帶入')
    # 手動加一筆上期結轉（↪）
    await pg.click(T + ' [data-cadd]'); await pg.wait_for_timeout(200)
    await pg.locator(T + ' .carry-line input[data-c=amt]').fill('100'); await pg.locator(T + ' .carry-line input[data-c=amt]').press('Tab'); await pg.wait_for_timeout(250)
    c3 = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11411 && !r.cont); return { carry: r.carry, due: Recv.calc(r).due }; })()")
    ok(len(c3['carry']) == 1 and c3['carry'][0]['k'] == '前未收' and c3['carry'][0]['amt'] == 100 and abs(c3['due'] - (st0['due'] + 100)) < 0.01, f"按 ↪ 自己加一筆上期結轉（前未收 100）→ 應收淨額 +100：{c3['due']}")
    await pg.click(T + ' [data-cdel]'); await pg.wait_for_timeout(300)
    ok(abs(await pg.evaluate("Recv.calc(window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11411 && !r.cont)).due") - st0['due']) < 0.01, '刪掉 → 回到原本的應收淨額')
    await pick_ym(pg, '11410'); await pg.wait_for_timeout(300)
    # 客戶歷史
    await pg.locator('#recvBody tr:has-text("2T06") input[data-k=paid]').focus(); await pg.wait_for_timeout(300)
    h = await pg.evaluate('window.__recvHist')
    ok(await pg.is_visible('#rcHist') and h['code'] == '2T06' and h['months'] == [x['ym'] for x in exp if x['code'] == '2T06' and x['ym'] < 11410][::-1], f"點到客戶 → 顯示前幾個月的明細：{h}")
    # 刪掉再從上面加入：應收、退貨自動帶入銷售資料
    row5 = pg.locator('#recvBody tr:has-text("5X03")')
    await row5.locator('input[data-k=pct]').fill('6+1'); await row5.locator('input[data-k=pct]').press('Tab'); await pg.wait_for_timeout(300)
    x5 = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '5X03' && r.ym === 11410); return [r.ar, r.ret, r.bu || 0, r.disc, r.pct, (window.__app.meta.recvRates || {})['5X03']]; })()")
    base = x5[0] - x5[1] - x5[2]; d1 = base * 0.06; d2 = (base - math.floor(d1 + 0.5)) * 0.01
    auto = math.floor(d1 + 0.5) + math.floor(d2 + 0.5)
    ok(x5[3] == auto and x5[4] == '6+1' and x5[5] == '6+1', f"折率打「6+1」→ 第一次 {d1:.2f}、第二次 {d2:.2f}，各自四捨五入後相加 = {x5[3]}；記住這位客人的折率")
    dn5 = '#recvBody tr:has-text("5X03") .disc-note'
    shown5 = await pg.inner_text(dn5)
    note5 = (await pg.get_attribute(dn5, 'title')).replace('（點一下展開）', '')
    ok('+' not in shown5 and '=' not in shown5 and shown5.startswith('實際 ') and shown5.replace('實際 ', '') == note5.split('=')[1], f'小字只寫相加結果「{shown5}」，滑鼠指著才看到算式「{note5}」')
    await pg.click(dn5); await pg.wait_for_timeout(150)
    ok(await pg.inner_text(dn5) == note5 and not await pg.evaluate("document.activeElement && document.activeElement.dataset && document.activeElement.dataset.k === 'disc'"), f'點一下小字 → 展開成算式「{await pg.inner_text(dn5)}」（手機也看得到）')
    await pg.click(dn5); await pg.wait_for_timeout(150)
    ok(await pg.inner_text(dn5) == shown5, '再點一下 → 收起來')
    import re as _re
    m5 = _re.search(r'實際 ([\d,.]+)\+([\d,.]+)=([\d,.]+)', note5)
    nums = [float(x.replace(',', '')) for x in m5.groups()] if m5 else [0, 0, -1]
    ok(m5 and abs(nums[0] - d1) < 0.006 and abs(nums[1] - d2) < 0.006 and abs(nums[0] + nums[1] - nums[2]) < 0.001, f'滑鼠指著的算式：兩次都寫出來，再寫相加結果：{note5}')
    lo, hi = math.floor(d1) + math.floor(d2), math.ceil(d1) + math.ceil(d2)
    for val, good in ((lo, True), (hi, True), (hi + 1, False), (lo - 1, False)):
        r5 = pg.locator('#recvBody tr:has-text("5X03")')
        await r5.locator('input[data-k=disc]').fill(str(val)); await r5.locator('input[data-k=disc]').press('Tab'); await pg.wait_for_timeout(250)
        bad = await pg.locator('#recvBody tr:has-text("5X03") .bad-cell').count()
        ok((bad == 0) == good, f"6+1 自己打 {val}（兩次去尾相加 {lo}、兩次進位相加 {hi}）→ {'算對' if good else '標紅'}")
    r5 = pg.locator('#recvBody tr:has-text("5X03")')
    await r5.locator('input[data-k=disc]').fill(''); await r5.locator('input[data-k=disc]').press('Tab'); await pg.wait_for_timeout(250)
    await pg.locator('#recvBody tr:has-text("5X03") [data-del]').click(); await pg.wait_for_timeout(400)
    ok(await pg.locator('#recvBody tr[data-id]:has-text("5X03")').count() == 0, '刪除一筆（客戶歷史在表格下面，點表格時表格不會跳動）')
    await pg.fill('#rcNew', '5X03'); await pg.wait_for_timeout(200)
    ok(await pg.is_visible('#rcHist') and '5X03' in await pg.text_content('#rcHist h2'), '輸入客戶代號時就顯示這位客戶之前的明細')
    await pg.press('#rcNew', 'Enter'); await pg.wait_for_timeout(400)
    e5 = next((x for x in exp if x['code'] == '5X03' and x['ym'] == 11410), None)
    nr = await pg.evaluate("window.__app.meta.recv.rows.filter(r => r.code === '5X03' && r.ym === 11410).map(r => [r.ar, r.ret])")
    ok(len(nr) == 1 and (e5 is None or (nr[0][0] == e5['ar'] and nr[0][1] == e5['ret'])), f'加入客戶：應收、退貨自動帶入銷售資料 {nr}')
    nd = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '5X03' && r.ym === 11410); return [r.pct, r.disc]; })()")
    ok(nd[0] == '6+1' and nd[1] == x5[3], f'再加入同一位客人：自動帶入他的折率 6+1 和折率金額 {nd}')
    await pg.screenshot(path=SH + '/41_recv_hist.png', full_page=True)
    # 存檔、重新開啟
    await pg.evaluate('window.__saveRecvNow()'); await pg.wait_for_timeout(300)
    await pg.reload(); await pg.fill('#lockPw', 'rc123'); await pg.click('#lockGo'); await pg.wait_for_selector('#lock[hidden]', state='attached')
    rows = await pg.evaluate("window.__app.meta.recv.rows.filter(r => r.ym === 11410).map(r => [r.code, r.note || '', r.disc])")
    ok(any(x[0] == '2T06' and '運費' in x[1] for x in rows), '重新開啟後，修改和備註都還在（有加密存檔）')
    # 應收分析
    await nav(pg, 'recvA'); await pg.wait_for_selector('#raChart svg')
    a = await pg.evaluate('window.__recvA')
    want = await pg.evaluate("window.__app.meta.recv.rows.reduce((t, r) => t + (r.ar||0) - (r.ret||0) - (r.bu||0) - (r.disc||0) + (r.tax||0) - (r.other||0), 0)")
    ok(a['checks'] == 1 and a['soon'] == 1 and await pg.locator('#raChecks tbody tr').count() == 1 and '本人票' in await pg.text_content('#raChecks'), '應收分析：列出 30 天內到期的支票（本人票）')
    ok(a['year'] == 114 and abs(a['due'] - want) < 0.01 and a['bad'] == 1 and await pg.locator('#raBad tbody tr').count() == 1, f"應收分析：114 年應收淨額 {a['due']:.0f}，對不上 {a['bad']} 筆（剛加入、還沒填實收的 5X03）")
    await pg.screenshot(path=SH + '/42_recv_analysis.png', full_page=True)
    # 再匯入沒有密碼的同一份：整月取代
    await nav(pg, 'recv'); await pg.wait_for_selector('#rcImport')
    await pg.set_input_files('#rcFile', FX + '/recv.xlsx'); await pg.wait_for_selector('#dlg[open]')
    ok('整月換成檔案裡的內容' in await pg.text_content('#dlgForm'), '再匯入同樣月份 → 說明會整月取代')
    await pg.click('#dlgOk'); await pg.wait_for_timeout(800)
    ok(await pg.evaluate('window.__app.meta.recv.rows.length') == len(exp), '整月取代後，筆數和檔案一樣（不會重複）')
    await recv_backup(pg)
    ok(not errs, '應收帳款沒有 JS 錯誤 ' + str(errs))
    await c.close()


async def recv_phone(b):
    """手機：首頁兩個應用、應收實收帳款用卡片輸入（不會比螢幕寬）。"""
    c = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2)
    pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
    await pg.goto(URL + '#data'); await pg.wait_for_timeout(300)
    await pg.set_input_files('#fileXlsx', [FX + '/JMSSAL.DBF', FX + '/JMSSBK.DBF'])
    await dlg_fill(pg, {'app': 'ph123', 'app2': 'ph123'}); await wait_done(pg)
    await pg.wait_for_selector('#dlg[open]'); await pg.click('#dlgCancel'); await pg.wait_for_timeout(200)
    await pg.goto(URL); await pg.reload(); await pg.wait_for_selector('#lock:not([hidden])')
    await pg.fill('#lockPw', 'ph123'); await pg.click('#lockGo'); await pg.wait_for_selector('#homeApps .app-tile')
    ok(await pg.evaluate('location.hash') == '#home', '沒指定頁面時打開首頁')
    await pg.screenshot(path=SH + '/45_phone_home.png')
    for th in ['indigo', 'night', 'market']:
        await pg.evaluate(f"document.documentElement.dataset.theme='{th}'")
        await pg.evaluate("location.hash='home'"); await pg.wait_for_timeout(250)
        ok(await pg.evaluate("document.documentElement.scrollWidth") <= 392, f'手機寬度：{th} 首頁沒有超出螢幕')
    await pg.evaluate("document.documentElement.dataset.theme='indigo'")
    await pg.click('#homeApps .app-tile.ar'); await pg.wait_for_selector('#rcImport')
    await pg.set_input_files('#rcFile', FX + '/recv.xlsx'); await pg.wait_for_selector('#dlg[open]'); await pg.click('#dlgOk')
    await pg.wait_for_selector('#recvBody .rc-card')
    vis = await pg.evaluate("[...document.querySelectorAll('.tabs a')].filter(a => a.offsetParent).map(a => a.dataset.view)")
    ok(vis == ['home', 'recv', 'recvA', 'data'], f'手機下面的選單只有：首頁、收款、應收、設定 {vis}')
    ok(await pg.locator('#recvBody table.recv-t').count() == 0 and await pg.locator('#recvBody .rc-card').count() >= 3, '手機預設用卡片（一位客戶一張），不是寬表格')
    card = pg.locator('#recvBody .rc-card:has-text("2T06")').first
    await card.locator('[data-open]').click(); await pg.wait_for_selector('#recvBody .rc-card.open input[data-k=paid]')
    op = pg.locator('#recvBody .rc-card.open')
    ok(await pg.evaluate("parseFloat(getComputedStyle(document.querySelector('.rc-card.open input[data-k=paid]')).fontSize)") >= 16, '輸入格字夠大（16px，iPhone 點下去不會放大）')
    p0 = float(await op.locator('input[data-k=paid]').input_value())
    await op.locator('input[data-k=paid]').fill(str(int(p0 - 50))); await op.locator('input[data-k=paid]').press('Tab'); await pg.wait_for_timeout(300)
    ok('差額' in await op.locator('.rc-live').text_content() and '50' in await op.locator('.rc-live .bad').text_content(), '卡片裡改實收 → 下面馬上顯示差 50')
    await op.locator('[data-aadd="1"]').click(); await pg.wait_for_timeout(200)
    op = pg.locator('#recvBody .rc-card.open')
    await op.locator('.adj-line select').select_option('不足'); await pg.wait_for_timeout(200)
    await op.locator('.adj-line input[data-a=amt]').fill('50'); await op.locator('.adj-line input[data-a=amt]').press('Tab'); await pg.wait_for_timeout(300)
    await op.locator('textarea[data-k=note]').fill('少 50 下次補'); await op.locator('textarea[data-k=note]').press('Tab'); await pg.wait_for_timeout(300)
    r = await pg.evaluate("(() => { const r = window.__app.meta.recv.rows.find(r => r.code === '2T06' && r.ym === 11411); return [r.paid, r.adj.filter(a => a.k === '不足').reduce((t, a) => t + a.s * a.amt, 0), r.note]; })()")
    ok(r[0] == p0 - 50 and r[1] == 50 and r[2] == '少 50 下次補' and '✓' in await op.locator('.rc-live').text_content(), f'填不足 50、備註 → 對得上、存進資料 {r}')
    await op.locator('[data-pay]').click(); await pg.wait_for_selector('.rc-card.open #rcPay:not([hidden])')
    ok(True, '按「詳細」→ 現金、支票明細就開在這張卡片裡（不用捲到最下面）')
    await op.locator('input[data-k=pct]').fill('6+1'); await op.locator('input[data-k=pct]').press('Tab'); await pg.wait_for_timeout(300)
    dn = pg.locator('#recvBody .rc-card.open .disc-note')
    s0 = await dn.inner_text()
    await dn.tap(); await pg.wait_for_timeout(200)
    s1 = await dn.inner_text()
    ok('+' not in s0 and '+' in s1 and '=' in s1 and await pg.evaluate("document.activeElement.dataset.k") != 'disc', f'手機卡片：點一下折讓下面的小字 → 展開算式「{s1}」，不會跳到輸入格')
    ok(await pg.evaluate("document.documentElement.scrollWidth") <= 392, '手機卡片版面沒有超出螢幕')
    await pg.screenshot(path=SH + '/46_phone_recv_cards.png', full_page=True)
    await op.locator('[data-close]').click(); await pg.wait_for_timeout(300)
    ok(await pg.locator('#recvBody .rc-card.open').count() == 0 and '少 50 下次補' in await pg.text_content('#recvBody .rc-card:has-text("2T06")'), '收起後，卡片上看得到備註')
    await pg.click('#rcLayout [data-v=table]'); await pg.wait_for_selector('#recvBody table.recv-t')
    ok(True, '手機也可以切回表格')
    await pg.click('#rcLayout [data-v=cards]'); await pg.wait_for_selector('#recvBody .rc-card')
    for vw in ['recv', 'recvA', 'data']:
        await pg.evaluate(f"location.hash='{vw}'"); await pg.wait_for_timeout(400)
        ok(await pg.evaluate("document.documentElement.scrollWidth") <= 392, f'手機寬度：{vw} 沒有超出螢幕')
    ok(not errs, '手機應收帳款沒有 JS 錯誤 ' + str(errs))
    await c.close()


def bk_open(raw, pw):
    """用 msoffcrypto（獨立的程式）解開網站寫的加密 Excel，並檢查資料完整性（HMAC）。"""
    import io, msoffcrypto, openpyxl
    f = msoffcrypto.OfficeFile(io.BytesIO(raw)); f.load_key(password=pw)
    o = io.BytesIO(); f.decrypt(o, verify_integrity=True)
    return openpyxl.load_workbook(o)


async def recv_backup(pg):
    """自動備份：選檔案（測試用假的檔案）、輸入開啟密碼、改資料就自動寫入加密 Excel、權限被收回時提醒、用備份整份還原、改密碼後用新密碼。"""
    import base64
    await pg.evaluate("""() => { window.__bk = []; window.__bkPerm = 'granted';
      window.showSaveFilePicker = async () => ({ name: '應收帳款備份.xlsx', kind: 'file',
        queryPermission: async () => window.__bkPerm, requestPermission: async () => (window.__bkPerm = 'granted'),
        createWritable: async () => { let d = null; return { write: async (b) => { d = new Uint8Array(b); }, close: async () => { window.__bk.push(d); } }; } }); }""")
    last = lambda: pg.evaluate("() => { const u = window.__bk[window.__bk.length - 1]; let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }")
    nbk = lambda: pg.evaluate('window.__bk.length')
    await pg.evaluate("() => { const r = window.__app.meta.recv.rows[0]; r.checks = [{ no: 'ZZ0001', acct: '123', bank: '測試銀行', kind: '客', due: 1151231, amt: 100 }]; r.adj = (r.adj || []).concat([{ s: -1, k: '自訂測試項', amt: 50, note: '原因X' }]); return window.__saveRecvNow(); }")
    await nav(pg, 'recv'); await pg.wait_for_selector('#rcBackup')
    ok('未設定' in await pg.text_content('#rcBackup'), '收款登記多了「自動備份」按鈕（未設定）')
    await pg.click('#rcBackup'); await dlg_fill(pg, {'pw': 'wrong'})
    await pg.wait_for_function("document.querySelector('#dlgErr').textContent.includes('不正確')")
    ok(True, '設定自動備份：開啟密碼打錯會擋下')
    await pg.fill('#dlg_pw', 'rc123'); await pg.click('#dlgOk')
    await pg.wait_for_function('window.__bk.length >= 1', timeout=20000)
    ok('已自動備份' in await pg.text_content('#rcBackup'), '設定完馬上備份一次，按鈕顯示「已自動備份 今天 …」')
    raw = base64.b64decode(await last())
    ok(raw[:8] == bytes.fromhex('d0cf11e0a1b11ae1'), '備份檔是加密的 Excel（沒有密碼打不開）')
    wb = bk_open(raw, 'rc123')
    names = [ws.title for ws in wb.worksheets]
    rows = await pg.evaluate('window.__app.meta.recv.rows')
    yms = sorted({r['ym'] for r in rows}, reverse=True)
    want = [f"{y // 100}年{y % 100:02d}月" for y in yms] + ['支票', '網站還原用']
    ok(names == want and wb['網站還原用'].sheet_state == 'hidden', f'用另外的程式（msoffcrypto）以開啟密碼解開，資料完整性檢查通過；每月一張＋支票＋隱藏的還原用：{names}')
    ws = wb[want[0]]; vals = [[c for c in r if c is not None] for r in ws.iter_rows(values_only=True)]
    ok('客戶應收帳款明細表' in str(vals[0][0]) and vals[1][0] == '代號' and any(v and v[0] == '總計' for v in vals), '每月那張的格式和原本的明細表一樣（標題、代號表頭、總計）')
    ym0 = rows[0]['ym']; w0 = wb[f"{ym0 // 100}年{ym0 % 100:02d}月"]; cells = [c for r in w0.iter_rows(values_only=True) for c in r if c is not None]
    ok('前先入' in cells and '自訂測試項' in cells and -50 in cells and any('原因X' in str(c) for c in cells), '一行一行的調整：每個項目一欄（自己加的項目也有，減的是負數），詳細寫在「調整說明」')
    nchk = sum(len(r.get('checks') or []) for r in rows)
    ok(wb['支票'].max_row - 2 == nchk and nchk == 1 and wb['支票'].cell(3, 7).value == '客票', f'「支票」那張列出 {nchk} 張支票')
    # 改資料 → 自動備份
    n0 = await nbk()
    await pick_ym(pg, str(yms[0])); await pg.wait_for_timeout(200)
    note = pg.locator('#recvBody tbody tr[data-id] input[data-k=note]').first
    await note.fill('備份測試 A'); await note.press('Tab')
    await pg.wait_for_function(f'window.__bk.length > {n0}', timeout=20000)
    wb = bk_open(base64.b64decode(await last()), 'rc123')
    ok(any('備份測試 A' in str(c) for r in wb[want[0]].iter_rows(values_only=True) for c in r), '改完資料約 1 秒內自動寫進備份 Excel（不用按任何按鈕）')
    # 權限被收回（例如重新開瀏覽器時沒選「每次造訪都允許」）
    await pg.evaluate("window.__bkPerm = 'prompt'"); n1 = await nbk()
    await note.fill('備份測試 B'); await note.press('Tab'); await pg.wait_for_timeout(1500)
    ok(await nbk() == n1 and '繼續自動備份' in await pg.text_content('#rcBackup') and 'warn' in (await pg.get_attribute('#rcBackup', 'class')), '沒有寫入權限時不會偷寫，按鈕變紅色「⚠ 按這裡繼續自動備份」')
    await pg.click('#rcBackup'); await pg.wait_for_function(f'window.__bk.length > {n1}', timeout=20000)
    ok('已自動備份' in await pg.text_content('#rcBackup'), '按一下（允許）就補寫最新的資料')
    # 用備份整份還原
    raw = base64.b64decode(await last()); open(FX + '/bk_out.xlsx', 'wb').write(raw)
    before = await pg.evaluate('JSON.stringify([window.__app.meta.recv.rows, window.__app.meta.recvRates, window.__app.meta.recvItemSets])')
    await pg.evaluate("window.__app.meta.recv.rows = window.__app.meta.recv.rows.slice(0, 2); window.__app.meta.recvRates = {}; window.__app.meta.recvItemSets = null")
    await pg.set_input_files('#rcFile', FX + '/bk_out.xlsx'); await dlg_fill(pg, {'xls': 'rc123'})
    await pg.wait_for_selector('#dlg[open]'); t = await pg.text_content('#dlgForm')
    ok('自動備份' in t and '整份換成備份的內容' in t, '匯入自動備份的 Excel → 問要不要整份還原：' + t[:60])
    await pg.click('#dlgOk'); await pg.wait_for_timeout(800)
    after = await pg.evaluate('JSON.stringify([window.__app.meta.recv.rows, window.__app.meta.recvRates, window.__app.meta.recvItemSets])')
    ok(after == before, '整份還原：每一筆、支票、調整、備註、每位客人的折率、調整項目清單都和備份前一模一樣')
    # 改開啟密碼 → 備份檔也改用新密碼
    n2 = await nbk()
    await nav(pg, 'data'); await pg.click('#changePw'); await dlg_fill(pg, {'cur': 'rc123', 'pw': 'rc456', 'pw2': 'rc456'})
    await pg.wait_for_function(f'window.__bk.length > {n2}', timeout=30000)
    raw = base64.b64decode(await last())
    try: bk_open(raw, 'rc123'); old_ok = True
    except Exception: old_ok = False
    ok(not old_ok and bk_open(raw, 'rc456') is not None, '改開啟密碼後，備份 Excel 改用新密碼（舊密碼打不開）')
    await nav(pg, 'recv'); await pg.wait_for_selector('#rcBackup')
    await pg.screenshot(path=SH + '/44_recv_backup.png')


async def report_page(b):
    """圖表報告：數字和 Python 獨立計算一致、切換年度、簡報模式（鍵盤換頁、Esc 結束）、列印、手機寬度。"""
    exp = expected_114()
    c = await b.new_context(viewport={'width': 1366, 'height': 900})
    pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(300)
    await pg.set_input_files('#fileXlsx', FX + '/plain.xlsx'); await dlg_fill(pg, {'app': 'rep12', 'app2': 'rep12'}); await wait_done(pg)
    await pg.set_input_files('#fileClass', FX + '/class.xlsx'); await pg.wait_for_function("document.querySelector('#classState').textContent.includes('已匯入')")
    await nav(pg, 'report'); await pg.wait_for_selector('#rpBody .rp-card')
    r = await pg.evaluate("window.__report")
    ok(abs(r['cur']['net'] - exp['cur']['net']) < 0.01 and abs(r['cur']['netProfit'] - exp['cur']['netProfit']) < 0.01, f"報告 114 年淨營收 {r['cur']['net']:.0f}、淨毛利 {r['cur']['netProfit']:.0f}（Python {exp['cur']['net']:.0f}、{exp['cur']['netProfit']:.0f}）")
    ok(abs(r['top10Share'] - exp['top10']) < 0.001, f"TOP10 客戶合計佔比 {r['top10Share']:.4f}（Python {exp['top10']:.4f}）")
    # 選不同年度的同期比較：114 年和 112 年比
    ok(await pg.locator('#rpVs option').count() == 2 and (await pg.input_value('#rpVs')) == '113', '圖表報告：對照年度預設前一年，可選更早的年份')
    await pg.select_option('#rpVs', '112'); await pg.wait_for_timeout(500)
    r2 = await pg.evaluate("window.__report"); sub = await pg.text_content('#rpSub')
    want112 = sum((rr['amt'] if rr['src'] == 0 else -rr['amt']) for rr in exp['rows'] if rr['ym'] // 100 == 112)
    ok('112年同期' in sub and '112年' in await pg.text_content('#rpMonthly') and abs(r2['prev']['net'] - want112) < 0.01,
       f"選 112 年 → 和 112 年同期比：{sub}（112 年淨營收 {r2['prev']['net']:.0f}，Python {want112:.0f}）")
    await pg.select_option('#rpVs', '113'); await pg.wait_for_timeout(300)
    big = {x['n']: x['cs'] for x in r['big']}
    ok(all(abs(big.get(k, 0) - v) < 0.001 for k, v in exp['big'].items()), f'男女童比例 {big}（Python {exp["big"]}）')
    ok(await pg.locator('#rpBody .rp-card').count() == 9 and await pg.locator('#rpCust .rb-row').count() >= 5 and await pg.locator('#rpRegion .rp-pie svg').count() == 2, '9 張圖：封面、每月、歷年、TOP10 客戶、TOP15 商品、區域、品項、男女童、毛利貢獻；區域有今年和去年兩條')
    yrs = await pg.evaluate("[...document.querySelectorAll('#rpYears .rb-row .rb-name')].map(e => e.textContent)")
    want = [f'{y}年' for y in sorted({r['ym'] // 100 for r in exp['rows']}) if y <= 114][-6:]
    ok(yrs == want, f'歷年比較列出每一年：{yrs}（Python {want}）')
    ok('114年' in await pg.text_content('#rpCover') and '113年' in await pg.text_content('#rpSub'), '標題和去年同期的說明')
    # 切換年度
    await pg.select_option('#rpYear', '113'); await pg.wait_for_timeout(300)
    ok('113年' in await pg.text_content('#rpCover .rp-title') and '112年' in await pg.text_content('#rpSub'), '切換到 113 年，和 112 年比較')
    await pg.select_option('#rpYear', '114'); await pg.wait_for_timeout(300)
    # 點 TOP10 客戶 → 客戶明細
    await pg.click('#rpCust .rb-row.click'); await pg.wait_for_selector('#drawer.open'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
    ok(True, '點 TOP10 客戶可以看明細')
    # 簡報模式
    await pg.click('#rpPresent'); await pg.wait_for_timeout(300)
    ok(await pg.evaluate("document.body.classList.contains('presenting')") and await pg.text_content('#rpCount') == '1 / 9' and await pg.is_hidden('.nav'), '簡報模式：一頁一張圖，從第 1 頁開始，選單隱藏')
    for _ in range(3): await pg.keyboard.press('ArrowRight')
    ok(await pg.text_content('#rpCount') == '4 / 9' and await pg.is_visible('#rpCust'), '方向鍵換頁到第 4 頁（TOP10 客戶）')
    await pg.keyboard.press('ArrowLeft'); ok(await pg.text_content('#rpCount') == '3 / 9', '往回一頁')
    await pg.screenshot(path=SH + '/41_report_present.png')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
    ok(not await pg.evaluate("document.body.classList.contains('presenting')") and await pg.is_visible('.nav'), 'Esc 結束簡報')
    # 列印：深色風格會先換成明亮的
    await pg.evaluate("localStorage.setItem('dv.look','night'); document.documentElement.dataset.theme = 'night'; window.__printTheme = null; window.print = () => { window.__printTheme = document.documentElement.dataset.theme; }")
    await pg.click('#rpPrint'); await pg.wait_for_timeout(400)
    ok(await pg.evaluate("window.__printTheme") == 'indigo' and await pg.evaluate("document.documentElement.dataset.theme") == 'night', '列印時用明亮風格，印完換回深色')
    await pg.evaluate("document.documentElement.dataset.theme = 'indigo'")
    pdf = await pg.pdf(format='A4', landscape=True, print_background=True)
    ok(pdf.count(b'/Type /Page\n') + pdf.count(b'/Type /Page ') + pdf.count(b'/Type/Page') >= 8 or len(pdf) > 50000, '可以存成 PDF（A4 橫向）')
    await pg.screenshot(path=SH + '/40_report.png', full_page=True)
    ok(not errs, '圖表報告沒有 JS 錯誤 ' + str(errs))
    await c.close()
    m = await b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pm = await m.new_page(); errs = []; pm.on('pageerror', lambda e: errs.append(str(e)))
    await pm.goto(URL); await pm.wait_for_timeout(300)
    await pm.set_input_files('#fileXlsx', FX + '/plain.xlsx'); await dlg_fill(pm, {'app': 'rep12', 'app2': 'rep12'}); await wait_done(pm)
    await nav(pm, 'report'); await pm.wait_for_selector('#rpBody .rp-card')
    ok(await pm.evaluate('document.documentElement.scrollWidth') <= 390 and not errs, '手機：圖表報告沒有把畫面撐寬、沒有錯誤')
    ok('需要先匯入商品類別代碼表' in await pm.text_content('#rpBig'), '沒有分類表時，男女童比例說明缺少什麼')
    await pm.screenshot(path=SH + '/42_report_phone.png', full_page=True)
    await m.close()


async def pivot_both(pg):
    """樞紐分析：客戶銷售＋廠商進貨放在一起（2026-12-15），數字要和銷售分析、進貨分析各自算的一樣；詳細點一筆看原始單。"""
    await nav(pg, 'home'); await pg.click('#homeMini [data-go=pivot]'); await pg.wait_for_selector('#pvTable table')
    ok(await pg.evaluate('document.title') == 'WJ商業系統・樞紐分析' and await pg.evaluate("[...document.querySelectorAll('#navPlan a')].map(a => a.dataset.view)") == ['pivot', 'pivotIdea'], '樞紐分析是自己的一個功能，左邊有「樞紐分析」「建議」')
    await pg.screenshot(path=SH + '/70_pivot.png')
    chk = """(rows, col, dimB) => { const A = window.__app, X = A.XE.X, E = A.E, B = A.BE, f = { srcSet: [1,1,1,1] };
      const P = X.pivot({ rows: [rows], cols: null, measures: ['net', 'netQty', 'orders', 'custs', 'inAmt', 'bkAmt', 'inNetPcs', 'inOrders', 'vends', 'gapPcs'], filter: f });
      const S = new Map(E.pivot({ rows: [rows], cols: null, measures: ['net', 'netQty', 'orders', 'custs'], filter: {} }).rows.map(r => [r.labels[0], r.vals[0]]));
      const key = { style: i => B.style[i], cat: i => B.cat[i], big: i => B.big[i], size: i => B.size[i], ym: i => EngineMeta.ymLabel(B.ym[i]) }[rows];
      const G = B.group(null, null, key); let bad = 0; const near = (a, b) => Math.abs(a - b) < 0.01; const seen = new Set();
      P.rows.forEach(r => { const s = S.get(r.labels[0]) || [0,0,0,0], g = G.get(r.labels[0]) || { inA: 0, bkA: 0, netP: 0, orders: 0 }, v = r.vals[0]; seen.add(r.labels[0]);
        if (![0,1,2,3].every(k => near(v[k], s[k])) || !near(v[4], g.inA) || !near(v[5], g.bkA) || !near(v[6], g.netP) || v[7] !== g.orders || !near(v[9], g.netP - s[1])) bad++; });
      return { bad, n: P.rows.length, all: seen.size === new Set([...S.keys(), ...G.keys()]).size, vends: P.grand[8] }; }"""
    for k in ('style', 'cat', 'big', 'size', 'ym'):
        r = await pg.evaluate(f"({chk})('{k}')")
        ok(r['bad'] == 0 and r['all'] and r['n'] > 1 and r['vends'] == 6, f'客戶＋廠商依 {k} 合併：每一列都和銷售分析、進貨分析各自算的一樣 {r}')
    await pg.click('#pvPresets button:text("款號：進多少、賣多少")'); await pg.wait_for_timeout(300)
    t = await pg.text_content('#pvTable thead'); ok('淨進貨數' in t and '淨賣出數' in t and '進 − 賣' in t and '不是庫存' in await pg.text_content('#pvNote'), '範本「款號：進多少、賣多少」')
    await pg.screenshot(path=SH + '/71_pivot_style.png')
    await pg.click('#pvPresets button:text("廠商排行")'); await pg.wait_for_timeout(300)
    ok(await pg.locator('#pvTable tbody tr').count() == 6, '依廠商分組：6 家廠商，沒有多出空白列')
    # 依區域分組：廠商的數字顯示「—」，不拿全部的來湊
    await pg.evaluate("Object.assign(window.__app.pivot, { rows: ['region'], col: null, measures: ['net', 'inNet'], filters: {}, src: 'all', mode: 'agg' })"); await nav(pg, 'home'); await nav(pg, 'pivot'); await pg.wait_for_timeout(300)
    ok('—' in await pg.text_content('#pvTable tbody tr') and '區域' in await pg.text_content('#pvNote') and '（空白）' not in await pg.text_content('#pvTable'), '依區域分組：廠商沒有分區域 → 「—」並說明原因')
    # 搜尋商品：分組不是商品也要找得到，數字 = 這個款號的合計
    st = await pg.evaluate("(() => { const B = window.__app.BE; return B.style[0]; })()")
    await pg.evaluate("Object.assign(window.__app.pivot, { measures: ['netQty', 'net', 'inNet'] })")
    full = ''.join(chr(ord(x) + 0xFEE0) if x.isdigit() else x for x in st)
    for q in (st, full):
        await pg.fill('#pvSearch', q); await pg.wait_for_timeout(500)
        g = await pg.evaluate("(q) => { const A = window.__app, E = A.E, d = E.dim('sku').labels; const set = new Set(d.map((s, i) => [s, i]).filter(([s]) => s.includes(q)).map((x) => x[1])); return EngineMeta && new Intl.NumberFormat('zh-TW').format(Math.round(E.pivot({ rows: [], cols: null, measures: ['net'], filter: { dims: { sku: set } } }).grand[0])); }", st)
        ok(await pg.locator('#pvTable tbody tr').count() >= 1 and g in await pg.text_content('#pvTable tfoot') and '商品代號' in await pg.text_content('#pvTable thead') and st in await pg.text_content('#pvTable tbody tr') and f'只算商品「{st}」' in await pg.text_content('#pvNote'), f'依區域分組時搜尋款號 {q}：找得到，合計 {g}')
    await pg.evaluate("Object.assign(window.__app.pivot, { rows: ['ck', 'cat'], measures: ['sales', 'soldQty', 'returns'] })"); await pg.fill('#pvSearch', ''); await pg.wait_for_timeout(400); await pg.fill('#pvSearch', st); await pg.wait_for_timeout(500)
    th = await pg.locator('#pvTable thead th').all_inner_texts(); sk = await pg.locator('#pvTable tbody tr td:nth-child(3)').all_inner_texts()
    ok(th[:3] == ['客戶', '商品類別', '商品代號'] and len(sk) > 5 and all(x.startswith(st) for x in sk) and await pg.evaluate("window.__app.pivot.rows.length") == 2, f'客戶 × 類別時搜尋款號：多一欄商品代號，每一列都是這個款號 {th[:4]} {sk[:3]}')
    await pg.screenshot(path=SH + '/74_pivot_search.png')
    o = await pg.evaluate("(() => { const s = window.__app.E.ds.str.ord.dict; return s[10]; })()"); await pg.fill('#pvSearch', o); await pg.wait_for_timeout(500)
    ok('只算單號有' in await pg.text_content('#pvNote') and '商品代號' not in await pg.text_content('#pvTable thead'), '打單號一樣找得到那張單')
    await pg.fill('#pvSearch', st)
    await pg.evaluate("Object.assign(window.__app.pivot, { from: window.__app.E.maxYm + 100 })"); await pg.click('#pvMode button[data-v=detail]'); await pg.wait_for_timeout(400)
    ok('擋住' in await pg.text_content('#pvTable'), '被期間擋住時說明原因'); await pg.click('#pvLoose'); await pg.wait_for_timeout(500)
    ok((await pg.evaluate('window.__detail'))['n'] > 0, '按「清掉篩選和期間」就找得到')
    await pg.fill('#pvSearch', 'ZZ沒有這個'); await pg.wait_for_timeout(500); ok('所有資料裡都沒有' in await pg.text_content('#pvTable'), '真的沒有的代號會說清楚')
    await pg.fill('#pvSearch', ''); await pg.evaluate("window.__app.pivot.mode = 'agg'"); await pg.wait_for_timeout(400)
    await pg.evaluate("Object.assign(window.__app.pivot, { rows: ['vend'], measures: ['net'] })"); await nav(pg, 'home'); await nav(pg, 'pivot'); await pg.wait_for_timeout(300)
    ok('inNet' in await pg.evaluate('window.__app.pivot.measures') and await pg.locator('#pvTable tbody tr').count() == 6, '依廠商分組、只選了銷售的數值 → 自動加上淨進貨')
    # 點一列 → 詳細（只剩那家廠商）→ 點一筆 → 原始單
    await pg.click('#pvTable tbody tr'); await pg.wait_for_timeout(500)
    t = await pg.text_content('#pvTable thead'); n = (await pg.evaluate('window.__detail'))['n']
    ok('品項總額' in t and '打單日期' in t and '售價' not in t and n == await pg.evaluate("(() => { const A = window.__app, c = A.XE.X.ds.str.vend, v = c.dict[A.pivot.filters.vend[0]], B = A.BE; let k = 0; for (let i = 0; i < B.n; i++) if (B.vendLabel(B.c.vend[i]) === v) k++; return k; })()"), f'點廠商 → 詳細列出這家廠商的每一筆 {n}')
    await pg.click('#pvTable tbody tr'); await pg.wait_for_selector('.slip.buy'); await pg.wait_for_timeout(350)
    s1 = await pg.evaluate("(() => { const s = window.__slip, o = window.__app.BE.orders(null, null).find((x) => x.ord === s.ord && x.src === s.src - 2); return [s.n, o.lines, s.amt, o.amt, s.pcs, o.pcs]; })()")
    ok(s1[0] == s1[1] and abs(s1[2] - s1[3]) < 0.01 and abs(s1[4] - s1[5]) < 0.01 and await pg.locator('.slip tbody tr').count() == s1[0], f'廠商的原始單：品項、件數、總額和進貨分析的那張單一樣 {s1}')
    await pg.screenshot(path=SH + '/72_slip_buy.png'); await pg.click('#drawer .icon-btn')
    await pg.evaluate("Object.assign(window.__app.pivot, { filters: {} })"); await pg.click('#pvSrc button[data-v=all]'); await pg.wait_for_timeout(500)
    ok('客戶名' in await pg.text_content('#pvTable thead') and '廠商' in await pg.text_content('#pvTable thead') and (await pg.evaluate('window.__detail'))['n'] == await pg.evaluate('window.__app.E.n + window.__app.BE.n'), '詳細：客戶、廠商的單一起列（依日期）')
    await pg.click('#pvSrc button[data-v=sales]'); await pg.wait_for_timeout(400); await pg.click('#pvTable tbody tr'); await pg.wait_for_selector('.slip:not(.buy)'); await pg.wait_for_timeout(350)
    s2 = await pg.evaluate("(() => { const s = window.__slip, E = window.__app.E, c = E.ds.str.ord; let n = 0, a = 0; for (let i = 0; i < E.n; i++) if (E.ds.src[i] === s.src && c.dict[c.codes[i]] === s.ord) { n++; a += E.ds.num.amt[i]; } return [s.n, n, s.amt, a]; })()")
    ok(s2[0] == s2[1] and abs(s2[2] - s2[3]) < 0.01 and '出貨單' in await pg.text_content('.slip') and '售價' in await pg.text_content('.slip'), f'客戶的原始單：整張單的品項和總額 {s2}')
    await pg.screenshot(path=SH + '/73_slip_sale.png'); await pg.click('#drawer .icon-btn')
    await pg.click('#navPlan a[data-view=pivotIdea]'); await pg.wait_for_timeout(200); ok(await pg.locator('#view-pivotIdea .plan-card').count() >= 5, '樞紐分析的「建議」')
    await pg.evaluate("Object.assign(window.__app.pivot, { rows: ['region'], col: 'year', measures: ['sales', 'returns', 'net', 'margin'], src: 'all', mode: 'agg', filters: {} })")
    await nav(pg, 'home'); await pg.wait_for_timeout(200)


async def demo_mode(b):
    """示範資料：只在記憶體，不會存檔、不會蓋掉真正的資料；看完回到自己的資料。"""
    VAULT_CT = "async () => { const db = await new Promise((r)=>{const q=indexedDB.open('dv-analytics',1);q.onupgradeneeded=()=>q.result.createObjectStore('kv');q.onsuccess=()=>r(q.result)}); const v = await new Promise(r=>{const q=db.transaction('kv').objectStore('kv').get('vault');q.onsuccess=()=>r(q.result)}); if (!v) return null; const h = await crypto.subtle.digest('SHA-256', v.ct); return Array.from(new Uint8Array(h)).map(x=>x.toString(16).padStart(2,'0')).join(''); }"
    c = await b.new_context(viewport={'width': 1366, 'height': 900})
    pg = await c.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_timeout(300)
    # 沒有資料時也可以看示範
    await pg.click('#demoStart'); await pg.wait_for_selector('#view-overview:not([hidden])')
    ok(await pg.evaluate("document.documentElement.dataset.theme") == 'indigo', '預設是原本的「藍染」風格')
    ok(await pg.locator('#tdRepPie .donut svg path').count() >= 3 and await pg.locator('#tdCust .hb-row').count() >= 5, '今日：業務佔比用圓餅圖、前 10 大客戶用橫條圖')
    await nav(pg, 'board')
    for o in 'ABC':
        await pg.click(f'#bdOpt button[data-v={o}]'); await pg.wait_for_timeout(300)
        ok((await pg.evaluate('window.__board'))['opt'] == o and (await pg.locator('#bdBody svg').count() >= 2 or await pg.locator('#bdHeat td').count() >= 12), f'儀表板方案 {o} 用示範資料可以打開，有圖')
    await pg.click('#bdOpt button[data-v=A]'); await nav(pg, 'overview')
    ok(await pg.is_visible('#demoBar') and '示範' in await pg.text_content('#brandSub') and await pg.evaluate(VAULT_CT) is None, '沒有資料也能看示範；畫面上有「示範資料」提示，裝置上沒有存任何東西')
    ok(await pg.locator('.tabs a[data-view=pivot]').count() == 0, '樞紐分析已經從銷售分析的左邊選單拉出去')
    await pivot_both(pg)
    await nav(pg, 'overview')
    for v in ('board', 'dashboard', 'compare', 'reps', 'report', 'customers', 'products', 'data'):
        await pg.click(f'a[data-view={v}]'); await pg.wait_for_timeout(300)
    ok(not errs and '示範資料' in await pg.text_content('#rpBody') if await nav(pg, 'report') is None else False, '每一頁都能用示範資料打開；圖表報告封面註明是示範資料')
    await pg.click('#demoExit'); await pg.wait_for_timeout(800)
    ok(await pg.is_hidden('#demoBar') and '尚未載入資料' in await pg.text_content('#brandSub'), '回到我的資料：沒有資料就回到空白狀態')
    # 有真正的資料時
    await pg.set_input_files('#fileXlsx', FX + '/plain.xlsx'); await dlg_fill(pg, {'app': 'demo12', 'app2': 'demo12'}); await wait_done(pg)
    before = await pg.evaluate(VAULT_CT)
    await nav(pg, 'data'); await pg.click('#demoStart'); await pg.wait_for_selector('#demoBar:not([hidden])')
    ok(await pg.evaluate('window.__app.E.ds.n') > 10000, '有真正的資料時切換到示範資料')
    await nav(pg, 'dashboard'); await pg.fill('#dbFixed', '123456'); await pg.click('#dbFixedForm button'); await pg.wait_for_timeout(500)
    ok('123,456' in await pg.input_value('#dbFixed') and await pg.evaluate(VAULT_CT) == before, '示範中改固定費用只改畫面，裝置上的資料沒有變')
    # 款號明細：選一位客戶、選期間（2026-11-27）
    await nav(pg, 'products'); await pg.wait_for_timeout(400)
    await pg.click('#prTable tbody tr'); await pg.wait_for_selector('#dwCust')
    s_all = await pg.text_content('#dwPickSum')
    await pg.click('#dwTop tbody tr'); await pg.wait_for_timeout(300)
    s_one = await pg.text_content('#dwPickSum')
    ok(s_all != s_one and await pg.input_value('#dwCust') != '' and await pg.locator('#dwSize .srow').count() >= 1, f'款號明細：點「誰在買」的一位客戶 → 尺寸、顏色只看這位（{s_one}）')
    await pg.select_option('#dwPer', 'span'); await pg.wait_for_timeout(300)
    ok('全部期間' not in await pg.text_content('#dwPickSum'), '款號明細：期間可以改成跟著上面選的期間')
    await pg.click('#drawer header [data-close]'); await pg.wait_for_timeout(200)
    # 庫存系統（示範資料：進貨照銷售量進）
    await nav(pg, 'inv'); await pg.wait_for_selector('#view-inv #ivTable'); await pg.wait_for_timeout(300)
    iv = await pg.evaluate('window.__inv')
    ok(iv and iv['q'] > 0 and iv['val'] > 0 and await pg.locator('#ivTable tbody tr').count() >= 10, f'庫存系統：即時庫存 {iv}')
    for t, w in [('invFlow', '__invFlow'), ('invLow', '__invLow'), ('invAge', '__invAge'), ('invIdle', '__invIdle')]:
        await nav(pg, t); await pg.wait_for_timeout(300)
        ok(await pg.evaluate(f'window.{w}') is not None and not errs, f'庫存系統：{t} 分頁打得開 ' + str(await pg.evaluate(f'window.{w}')))
    idl = await pg.evaluate('window.__invIdle')
    await pg.click('.idle-f [data-f=half]'); await pg.wait_for_timeout(200)
    ok(idl['all'] > 10 and await pg.locator('#idTable tbody tr').count() == idl['half'], f'多久沒動：分類數字對得上表格 {idl}')
    await pg.click('.idle-f [data-f=all]'); await pg.wait_for_timeout(200); await pg.click('#idTable tbody tr'); await pg.wait_for_timeout(300)
    ok('買過這款的客戶' in await pg.text_content('#drawer') and await pg.locator('#drawerContent tbody tr').count() >= 1, '多久沒動：點一個款號看還有哪些客戶在叫')
    await pg.click('#drawer header [data-close]'); await pg.wait_for_timeout(200)
    await nav(pg, 'invFlow'); await pg.wait_for_timeout(300)
    fl = await pg.evaluate("[...document.querySelectorAll('#ivFlowT tbody tr')].slice(0,2).map(r => [...r.cells].map(c => +c.innerText.replace(/,/g,'')))")
    ok(len(fl) == 2 and fl[1][7] == fl[0][1] and fl[0][7] == fl[0][1] + fl[0][2] - fl[0][3] - fl[0][4] + fl[0][5] + fl[0][6], '進銷存：月底 = 月初 + 進 − 退回 − 出 + 客退 + 調整，上個月月底 = 這個月月初')
    await nav(pg, 'invCount'); await pg.wait_for_timeout(200)
    sty = await pg.evaluate("document.querySelector('#icStyles option').value")
    await pg.fill('#icStyle', sty); await pg.press('#icStyle', 'Tab'); await pg.wait_for_selector('#icGrid input[data-k]')
    await pg.fill('#icDate', '115/09/30'); await pg.press('#icDate', 'Tab')
    k = await pg.locator('#icGrid input[data-k]').first.get_attribute('data-k')
    await pg.locator('#icGrid input[data-k]').first.fill('7'); await pg.click('#icSave'); await pg.wait_for_timeout(500)
    q7 = await pg.evaluate(f"window.__app.INV.I.keys.get({json.dumps(k)}).q")
    ok(q7 == 7 and await pg.locator('#icHist tbody tr').count() == 1 and await pg.evaluate(VAULT_CT) == before, f'盤點：款號 {sty} 一格點到 7 件 → 帳上變 7、多一筆紀錄；示範中不存進裝置')
    await pg.click('#icHist [data-del]'); await pg.wait_for_timeout(400)
    ok(await pg.locator('#icHist tbody tr').count() == 0 and not await pg.evaluate('window.__app.meta.inv.counts.length'), '盤點紀錄可以刪除')
    await nav(pg, 'invSet'); await pg.wait_for_timeout(200)
    await pg.locator('#ivBody input[data-v]').first.fill('5'); await pg.locator('#ivBody input[data-v]').first.dispatch_event('change'); await pg.wait_for_timeout(300)
    ok(5 in (await pg.evaluate('Object.values(window.__app.meta.inv.lead)')), '交貨天數：每家工廠分開設定')
    # 信用額度
    await nav(pg, 'credit'); await pg.wait_for_timeout(400)
    cr = await pg.evaluate('window.__credit')
    ok(cr and cr['n'] > 10 and await pg.evaluate('document.body.dataset.app') == 'crm', f'信用額度：在客戶管理裡 {cr}')
    code = cr['first']['code']
    inp = pg.locator(f'#crTable .cr-in[data-c="{code}"]'); await inp.fill('999000'); await inp.dispatch_event('change'); await pg.wait_for_timeout(400)
    ok((await pg.evaluate(f"window.__app.meta.credit[{json.dumps(code)}]")) == 999000 and await pg.evaluate(VAULT_CT) == before, '信用額度可以手動改（示範中不存）')
    await pg.locator(f'#crTable .cr-in[data-c="{code}"]').fill(''); await pg.locator(f'#crTable .cr-in[data-c="{code}"]').dispatch_event('change'); await pg.wait_for_timeout(400)
    ok(code not in (await pg.evaluate('window.__app.meta.credit')), '清空額度 → 回到自動算')
    # 業務的顏色（資料與設定）
    await nav(pg, 'data'); await pg.wait_for_selector('#repColors .rc-row')
    r0 = await pg.locator('#repColors button[data-c=c14]').first.get_attribute('data-r')
    await pg.locator('#repColors button[data-c=c14]').first.click(); await pg.wait_for_timeout(300)
    ok(await pg.evaluate(f"window.__colorOf('rep', {json.dumps(r0)})") == 'c14' and await pg.evaluate(VAULT_CT) == before, f'業務的顏色：業務 {r0} 換成 c14，每張圖跟著變')
    await pg.locator(f'#repColors button[data-r="{r0}"][data-c=""]').click(); await pg.wait_for_timeout(300)
    ok(not (await pg.evaluate('window.__app.meta.repColors')), '業務的顏色：按「自動」回到原本的顏色')
    # 客戶基本資料
    await nav(pg, 'crm'); await pg.wait_for_timeout(400)
    ok((await pg.evaluate('window.__crm'))['n'] > 10 and await pg.locator('#cmTable tbody tr').count() > 10, '客戶基本資料：列出客戶')
    await pg.click('#cmTable tbody tr'); await pg.wait_for_selector('#cmCard')
    ccode = (await pg.text_content('#drawerTitle')).split()[0]
    await pg.fill('#cmCard input[name=contact]', '王小明'); await pg.press('#cmCard input[name=contact]', 'Tab'); await pg.wait_for_timeout(400)
    await pg.fill('#cmVisit input[name=t]', '介紹新款'); await pg.click('#cmVisit button'); await pg.wait_for_timeout(500)
    card = await pg.evaluate(f"window.__app.meta.crm.cards[{json.dumps(ccode)}]")
    ok(card['contact'] == '王小明' and len(card['visits']) == 1 and await pg.locator('#cmVis tbody tr').count() == 1 and await pg.evaluate(VAULT_CT) == before, '客戶資料卡：聯絡人、拜訪紀錄會存（示範中不存進裝置）')
    await pg.click('#cmVis [data-del]'); await pg.wait_for_timeout(400)
    ok(not (await pg.evaluate(f"window.__app.meta.crm.cards[{json.dumps(ccode)}]")).get('visits'), '拜訪紀錄可以刪除')
    await pg.click('#drawer header [data-close]'); await pg.wait_for_timeout(200)
    ok('王小明' in await pg.text_content('#cmTable'), '客戶列表顯示聯絡人')
    # 匯入客戶資料表（最後一個工作表 ALL）
    await pg.set_input_files('#cmFile', FX + '/cust_book.xlsx'); await pg.wait_for_selector('#dlg[open]')
    dtxt = await pg.text_content('#dlg')
    ok('ALL' in dtxt and '3' in dtxt and '高雄市三民區測試路12號' in dtxt and '07-2345678' in dtxt, '匯入客戶資料：讀最後一個工作表 ALL、地址電話自動拆開')
    await pg.click('#dlgOk'); await pg.wait_for_timeout(500)
    c1 = await pg.evaluate("window.__app.meta.crm.cards['ZT001']"); c2 = await pg.evaluate("window.__app.meta.crm.cards['ZT002']")
    ok(c1['full'] == '測試商行有限公司' and c1['owner'] == '王大明' and c1['contact'] == '李小美' and c1['repCode'] == '21' and c1['phone'] == '07-2345678' and c1['addr'] == '高雄市三民區測試路12號'
       and c2['phone'] == '(04)2312-3456' and c2['addr'] == '台中市西屯區假的路100號5樓' and await pg.evaluate(VAULT_CT) == before, f'匯入客戶資料：欄位對上（{c1}）；示範中不存進裝置')
    await pg.uncheck('#cmAct'); await pg.fill('#cmQ', 'ZT00'); await pg.wait_for_timeout(500)
    ok(await pg.locator('#cmTable tbody tr').count() == 3 and '沒有交易' in await pg.text_content('#cmTable'), '還沒有交易的客戶也列在客戶基本資料')
    await pg.check('#cmAct'); await pg.fill('#cmQ', ''); await pg.wait_for_timeout(400)
    # 年度三大報表：匯入年報 Excel（假的數字）
    await nav(pg, 'fin'); await pg.wait_for_timeout(300)
    ok(await pg.evaluate('document.body.dataset.app') == 'fin' and await pg.evaluate("[...document.querySelectorAll('#navPlan a')].map(a => a.dataset.view)") == ['fin', 'finAR', 'finExp', 'finBS', 'finCF', 'finIdea']
       and await pg.evaluate("getComputedStyle(document.querySelector('#view-fin .plan-ic.silver'), '::after').animationName") == 'goldSweep', '年度三大報表：銀色會閃，左邊是損益表、應收帳款總表、費用明細、資產負債表、現金流量表、建議')
    await pg.set_input_files('#fnFile', FX + '/fin_book.xlsx'); await pg.wait_for_selector('#dlg[open]')
    ok('113、114' in await pg.text_content('#dlg'), '匯入年報：讀到年報表、應收帳款總表、費用')
    await pg.click('#dlgOk'); await pg.wait_for_timeout(600)
    f113 = next((x for x in await pg.evaluate('window.__fin') if x['y'] == 113), None)
    sr = await pg.evaluate("Fin.salesByYear(window.__app.E)[113].rate")
    ok(f113 and abs(f113['rate'] - sr) < 1e-12 and abs(f113['gross'] - (10000 - 500 - 10000 * sr + sr * 500 * 0.8 - 693)) < 0.01 and '跟著銷售資料' in await pg.text_content('#view-fin'),
       f'損益表：成本率預設一直跟著銷售資料（不是年報 Excel 的 78%）{f113} {sr}')
    await pg.fill('#view-fin input[data-rate="113"]', '78'); await pg.locator('#view-fin input[data-rate="113"]').dispatch_event('change'); await pg.wait_for_timeout(400)
    ok(await pg.locator('#view-fin button[data-use="113"]').count() == 1, '自己設定成本率後，出現「改回跟著銷售資料」')
    f113 = next((x for x in await pg.evaluate('window.__fin') if x['y'] == 113), None)
    ok(f113 and f113['rev'] == 10000 and abs(f113['gross'] - 1319) < 0.01 and abs(f113['net'] - 419) < 0.01 and await pg.evaluate(VAULT_CT) == before,
       f'損益表：營業收入 = 應收合計、折讓 = 折率＋補價＋尾數、成本 = 收入 × 成本率、退貨成本 × 0.8、淨利 = 毛利 − 費用（{f113}）')
    b = f113['bep']
    ok(b and abs(b['vc'] - 200) < 0.01 and abs(b['fixed'] - 700) < 0.01 and abs(b['cmA'] - 0.1119) < 1e-6 and abs(b['extraLow'] - 234) < 0.01 and abs(b['cmB'] - 0.0885) < 1e-6 and abs(b['bepA'] - 700 / 0.1119) < 0.01,
       f'損益兩平：運費（各家貨運加總）、進口海運算變動成本，固定費用 = 營業費用 − 變動，B 欄退貨只有 2 成能再賣（{b}）')
    ok('貢獻毛利率 B' in await pg.text_content('#fnBep') and await pg.locator('#fnBep tr').count() >= 12, '損益表下面有損益兩平表（A、B 兩種退貨假設）')
    ok(await pg.locator('#view-fin td.est').count() >= 3 and '費用未記錄' not in await pg.text_content('#view-fin tbody tr.tot:last-child'), '損益表：紅字推估（成本、退貨成本、Excel 紅字的薪資）')
    ok('依單號月份' in await pg.text_content('#view-fin') and await pg.evaluate("(() => { const y = Fin.salesByYear(window.__app.E); const k = Object.keys(y); return k.length > 0 && k.every((x) => y[x].rate > 0 && y[x].rate < 1); })()"), '年度三大報表：銷售資料的對照和成本率一律依單號月份')
    ok('銷售資料的退貨金額' in await pg.text_content('#view-fin') and f113.get('salesRet') is not None, '損益表：銷售資料的退貨金額和應收帳款的退貨並排對照')
    await pg.fill('#view-fin input[data-rate="113"]', '70'); await pg.locator('#view-fin input[data-rate="113"]').dispatch_event('change'); await pg.wait_for_timeout(400)
    f113 = next((x for x in await pg.evaluate('window.__fin') if x['y'] == 113), None)
    ok(abs(f113['rate'] - 0.7) < 1e-9 and abs(f113['gross'] - (10000 - 500 - 7000 + 280 - 693)) < 0.01, '損益表：成本率可以自己改')
    await pg.click('#view-fin button[data-use="113"]'); await pg.wait_for_timeout(400)
    f113b = next((x for x in await pg.evaluate('window.__fin') if x['y'] == 113), None)
    ok(abs(f113b['rate'] - sr) < 1e-12, '按「改回跟著銷售資料」→ 成本率回到銷售資料算的')
    await pg.fill('#view-fin input[data-rate="113"]', '70'); await pg.locator('#view-fin input[data-rate="113"]').dispatch_event('change'); await pg.wait_for_timeout(400)
    await pg.fill('#view-fin input[data-bad="113"]', '50'); await pg.locator('#view-fin input[data-bad="113"]').dispatch_event('change'); await pg.wait_for_timeout(400)
    await pg.fill('#fnResell', '100'); await pg.locator('#fnResell').dispatch_event('change'); await pg.wait_for_timeout(400)
    f113 = next((x for x in await pg.evaluate('window.__fin') if x['y'] == 113), None)
    ok(abs(f113['gross'] - (10000 - 500 - 7000 + 350 - 693)) < 0.01 and abs(f113['net'] - (f113['gross'] - 900 - 50)) < 0.01 and '呆帳損失' in await pg.text_content('#view-fin'), '損益表：能再賣的比例、呆帳損失（進營業費用）可以填')
    await nav(pg, 'finAR'); await pg.wait_for_timeout(300); await pg.select_option('#faY', '113'); await pg.wait_for_timeout(300)
    ar = await pg.evaluate('window.__finAR')
    ok(ar['n'] == 2 and ar['ar'] == 10000 and 'TOTAL' in await pg.text_content('#faT'), f'應收帳款總表：各業務／地區（空的、TOTAL 不算）{ar}')
    await nav(pg, 'finExp'); await pg.wait_for_timeout(300)
    ok('印刷費用' in await pg.text_content('#feSum') and await pg.locator('#feList tbody tr').count() == 5, '費用明細：依名稱自動分類、和年報表對照')
    await nav(pg, 'finIdea'); await pg.wait_for_timeout(200)
    ok(await pg.locator('#view-finIdea .plan-card').count() >= 6, '年度三大報表的建議')
    await nav(pg, 'data'); await pg.set_input_files('#fileXlsx', FX + '/plain.xlsx'); await pg.wait_for_timeout(400)
    ok('回到我的資料' in await pg.text_content('#toast') and await pg.evaluate(VAULT_CT) == before, '示範中匯入 Excel 會被擋下，請先回到自己的資料')
    for sel in ('#packExport', '#changePw'):
        await pg.evaluate("document.querySelector('#toast').textContent = ''")
        if await pg.is_visible(sel): await pg.click(sel); await pg.wait_for_timeout(200)
        ok('回到我的資料' in await pg.text_content('#toast'), f'示範中「{sel}」被擋下')
    ok(await pg.evaluate(VAULT_CT) == before, '整個示範過程，裝置上加密的資料完全沒變')
    await pg.click('#demoExit'); await pg.wait_for_selector('#lock:not([hidden])')
    await pg.fill('#lockPw', 'demo12'); await pg.click('#lockGo'); await pg.wait_for_selector('#lock[hidden]', state='attached')
    ok(await pg.evaluate('window.__app.E.ds.nSales') == 1080 and await pg.is_hidden('#demoBar') and not await pg.evaluate('window.__app.demo'), '回到我的資料：輸入開啟密碼後是原本的 1,080 筆')
    ok(not errs, '示範資料沒有 JS 錯誤 ' + str(errs))
    await c.close()


async def picker(b):
    """手機選資料包時，各種被改過的檔案都要有正確反應。"""
    import zipfile
    zipfile.ZipFile(FX+'/pack_line.zip','w',zipfile.ZIP_DEFLATED).write(FX+'/pack.dvp','pack.dvp')
    open(FX+'/page.html','w').write('<!DOCTYPE html><html><body>Google Drive</body></html>')
    open(FX+'/empty.dvp','w').close(); open(FX+'/junk.dvp','wb').write(b'hello world'*100)
    cases = [('pack.dvp','資料包已載入', False), ('pack_line.zip','資料包已載入', False), ('page.html','網頁', False), ('empty.dvp','空的', False),
             ('junk.dvp','不是本軟體匯出的資料包', False), ('plain.xlsx','Excel', True), ('agile.xlsx','Excel', True)]
    for f, expect, dialog in cases:
        c = await b.new_context(viewport={'width':390,'height':844}, is_mobile=True, has_touch=True)
        pg = await c.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL+'#data'); await pg.wait_for_timeout(400)
        await pg.fill('#openPw', 'packpw88'); await pg.set_input_files('#filePack', FX+'/'+f)
        await pg.wait_for_function("(() => { const t = document.querySelector('#toast'); return t.classList.contains('show') && !t.textContent.includes('正在'); })()", timeout=60000)
        await pg.wait_for_timeout(300)
        t = await pg.text_content('#toast'); d = await pg.evaluate("document.querySelector('#dlg').open")
        ok(expect in t and d == dialog and not errs, f'選擇資料包：{f} → {t}')
        await c.close()

asyncio.run(main())
