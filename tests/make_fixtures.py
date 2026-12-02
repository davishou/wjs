"""產生測試用的假資料 Excel（不含任何公司資料）。

產出到 tests/fixtures/（已被 .gitignore 排除，不會進 repo）：
  plain.xlsx       約 1 千筆，沒有密碼
  mid_plain.xlsx   約 5 萬筆，沒有密碼
  big_plain.xlsx   約 18 萬筆，沒有密碼（--big 才產生）
  agile.xlsx       plain.xlsx 加上 Excel 2010+ 的開啟密碼（AES-256 + SHA-512）
  big_agile.xlsx   big_plain.xlsx 加密（--big 才產生）
  standard.xlsx    plain.xlsx 加上 Excel 2007 的開啟密碼（AES-128 + SHA-1）
  month.xlsx       每月加入用的新月份資料（115/01 新增、114/12 取代）
  month_agile.xlsx month.xlsx 加密
  class.xlsx       假的商品類別代碼表；class_agile.xlsx 是加密版
  mid_standard.xlsx

需要：pip install openpyxl cryptography
用法：python tests/make_fixtures.py [--big]
"""
import base64, hashlib, hmac, os, random, struct, sys
import openpyxl
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

HERE = os.path.dirname(os.path.abspath(__file__))
FX = os.path.join(HERE, 'fixtures')
AGILE_PW = '測試pw123'      # agile.xlsx 的密碼（含中文，順便測 UTF-16）
STANDARD_PW = 'Abc!2007'   # standard.xlsx 的密碼


# 假的商品：(類別代碼, 商品代號樣式, 尺寸, 售價)。代號寫法涵蓋「-」「/」和直接接在數字後面（AR9006XXL、6872XL-XXL）
PRODUCTS = [
    ('54', '5401-{}', ['M', 'L', 'XL'], 150),
    ('60', '6001/{}', ['M-L', 'XL-XXL'], 120),
    ('6-', '6872{}', ['M-L', 'XL-XXL'], 200),
    ('25', 'AR9006{}', ['L', 'XL', 'XXL'], 300),
    ('79', '7901-{}', ['90', '100', '110'], 100),
    ('92', '9200', [''], 50),          # 沒有尺寸（像運費）
    ('94', '9401-{}', ['F'], 80),      # 分類表裡沒有名稱的代碼
]
# 客戶：(代號, 名稱, 業務員)。9 開頭 → 其他地區；丁行 114 年起沒再買（可能流失）
CUSTS = [('1001', '甲商行', '01'), ('1002', '己百貨', '01'), ('3002', '乙公司', '02'), ('5003', '丙店', '03'), ('7004', '丁行', '02'), ('9005', '庚批發', '03')]
COLORS = ['01', '02', '05']


def make_xlsx(path, per_month):
    random.seed(1)
    wb = openpyxl.Workbook()
    wb.active.title = '樞紐'
    wb.active['A1'] = '這張工作表應該被忽略'
    s = wb.create_sheet('原始進貨表')
    s.append(['出貨日期', '商品類別', '商品代號', '顏色代號', '單位', '單價', '售價', '數量', '單位(數字)', '品項總額', '客戶代號', '客戶名', '業務員'])
    n = 0
    for y in (112, 113, 114):
        cost_ratio = 0.6 if y < 114 else 0.65   # 114 年毛利率變差
        custs = [c for c in CUSTS if not (y == 114 and c[1] == '丁行')]
        for m in range(1, 13):
            for k in range(per_month):
                c = random.choice(custs)
                cat, pat, sizes, price = random.choices(PRODUCTS, weights=[5, 4, 3, 3, 2, 1, 1])[0]
                size = random.choices(sizes, weights=list(range(len(sizes), 0, -1)))[0]   # 第一個尺寸最好賣
                color = random.choices(COLORS, weights=[3, 2, 1])[0]                       # 01 最好賣
                sku = pat.format(size) if '{}' in pat else pat
                q = random.randint(1, 20)
                unit, unitn = ('打', 2) if cat == '79' and k % 7 == 0 else ('件', 1)
                s.append([f'{y}{m:02d}{k:04d}', cat, sku, color, unit, round(price * cost_ratio, 2), price, q, unitn, q * price, c[0], c[1], c[2]])
                n += 1
    r = wb.create_sheet('原始退貨表')
    r.append(['退貨單號', '商品類別', '商品代號', '顏色代號', '單位', '單價', '售價', '數量', '單位(數字)', '退貨金額', '客戶代號', '客戶名', '業務員'])
    for y in (113, 114):
        for m in range(1, 13, 3):
            r.append([f'{y}{m:02d}900', '54', '5401-M', '01', '件', 90, 150, 2, 1, 300 if y == 113 else 3000, '1001', '甲商行', '01'])
    wb.save(path)
    print(f'{os.path.basename(path)}: {n} 筆進貨、8 筆退貨')


def make_class_xlsx(path):
    """假的商品類別代碼表（和使用者的格式一樣：商品類別(代碼)、商品類別、大類）。名稱都是假的。"""
    wb = openpyxl.Workbook()
    s = wb.active; s.title = '商品類別代碼'
    s.append(['商品類別(代碼)', '商品類別', '大類'])
    for row in [('54', '測試男褲', '男'), ('60', '測試女褲', '女'), ('6-', '測試女無縫', '女'), ('25', '測試男衣', '男'),
                ('79', '測試童褲', '童'), ('92', '測試運費', '配件'), (3, '測試手帕', '配件'), ('94', None, None), ('(空白)', None, None)]:
        s.append(list(row))
    wb.create_sheet('工作表2')
    wb.save(path)
    print(f'{os.path.basename(path)}: 商品類別代碼表（假資料）')


def make_month_xlsx(path):
    """每月加入用：115 年 1 月（新月份）25 筆進貨、2 筆退貨，加上 114 年 12 月（取代原有的 30 筆）10 筆進貨。"""
    wb = openpyxl.Workbook()
    s = wb.active; s.title = '原始進貨表'
    s.append(['出貨日期', '商品類別', '商品代號', '顏色代號', '單位', '單價', '售價', '數量', '單位(數字)', '品項總額', '客戶代號', '客戶名', '業務員'])
    for k in range(10):
        s.append([f'11412{k:04d}', '類A', 'A100-1', 'R', '雙', 60, 100, 1, 1, 100, '1001', '甲商行', '王'])
    for k in range(25):
        s.append([f'11501{k:04d}', '類D', 'D400-1', 'B', '雙', 120, 200, 2, 1, 400, '8005', '戊新店', '李'])
    r = wb.create_sheet('原始退貨表')
    r.append(['退貨單號', '商品類別', '商品代號', '顏色代號', '單位', '單價', '售價', '數量', '單位(數字)', '退貨金額', '客戶代號', '客戶名', '業務員'])
    for k in range(2):
        r.append([f'11501{900 + k}', '類D', 'D400-1', 'B', '雙', 120, 200, 1, 1, 200, '8005', '戊新店', '李'])
    wb.save(path)
    print(f'{os.path.basename(path)}: 每月加入用，35 筆進貨、2 筆退貨')


# ---------- 最小的 CFB（OLE 複合文件）寫入器 ----------
def write_cfb(path, info, pkg):
    SS = 512; END = 0xFFFFFFFE; FREE = 0xFFFFFFFF; FATSECT = 0xFFFFFFFD; DIFSECT = 0xFFFFFFFC
    mini_data = info + b'\0' * ((64 - len(info) % 64) % 64); n_mini = len(mini_data) // 64
    mini_secs = (len(mini_data) + SS - 1) // SS
    pkg_secs = (len(pkg) + SS - 1) // SS
    body = 2 + mini_secs + pkg_secs
    nfat = 1; ndif = 0
    while True:
        ndif = max(0, -(-(nfat - 109) // 127))
        if nfat * 128 >= body + nfat + ndif: break
        nfat += 1
    fat = []
    dif_sids = list(range(ndif)); fat += [DIFSECT] * ndif
    fat_sids = list(range(ndif, ndif + nfat)); fat += [FATSECT] * nfat
    dir_sid = len(fat); fat.append(END)
    mfat_sid = len(fat); fat.append(END)
    ms_sid = len(fat)
    for i in range(mini_secs): fat.append(len(fat) + 1 if i < mini_secs - 1 else END)
    pk_sid = len(fat)
    for i in range(pkg_secs): fat.append(len(fat) + 1 if i < pkg_secs - 1 else END)
    fat += [FREE] * (nfat * 128 - len(fat))

    def entry(name, typ, start, size, child=FREE, right=FREE):
        n = name.encode('utf-16le') + b'\0\0'
        return n + b'\0' * (64 - len(n)) + struct.pack('<HBB', len(n), typ, 1) + struct.pack('<III', FREE, right, child) + b'\0' * 36 + struct.pack('<II', start, size) + b'\0' * 4
    d = entry('Root Entry', 5, ms_sid, len(mini_data), child=1) + entry('EncryptionInfo', 2, 0, len(info), right=2) + entry('EncryptedPackage', 2, pk_sid, len(pkg)) + b'\0' * 128
    mfat = [i + 1 if i < n_mini - 1 else END for i in range(n_mini)] + [FREE] * (128 - n_mini)
    head = bytes.fromhex('d0cf11e0a1b11ae1') + b'\0' * 16 + struct.pack('<HHHHH', 0x3E, 3, 0xFFFE, 9, 6) + b'\0' * 6
    head += struct.pack('<IIIIIIIII', 0, nfat, dir_sid, 0, 4096, mfat_sid, 1, dif_sids[0] if ndif else END, ndif)
    first = fat_sids[:109]
    head += b''.join(struct.pack('<I', x) for x in first) + b''.join(struct.pack('<I', FREE) for _ in range(109 - len(first)))
    difs = b''
    rest = fat_sids[109:]
    for k in range(ndif):
        chunk = rest[k * 127:(k + 1) * 127]
        nxt = dif_sids[k + 1] if k + 1 < ndif else END
        difs += b''.join(struct.pack('<I', x) for x in chunk) + b''.join(struct.pack('<I', FREE) for _ in range(127 - len(chunk))) + struct.pack('<I', nxt)
    pad = lambda b: b + b'\0' * ((SS - len(b) % SS) % SS)
    out = head + difs + b''.join(struct.pack('<I', x) for x in fat) + d + b''.join(struct.pack('<I', x) for x in mfat) + pad(mini_data) + pad(pkg)
    open(path, 'wb').write(out)


def aes(key, mode, data, enc=True):
    c = Cipher(algorithms.AES(key), mode)
    x = c.encryptor() if enc else c.decryptor()
    return x.update(data) + x.finalize()


def encrypt_standard(src, dst, pw):
    """Excel 2007 的「Standard」加密（[MS-OFFCRYPTO] 2.3.4.5）。"""
    plain = open(src, 'rb').read()
    salt = os.urandom(16)
    h = hashlib.sha1(salt + pw.encode('utf-16le')).digest()
    for i in range(50000): h = hashlib.sha1(struct.pack('<I', i) + h).digest()
    hf = hashlib.sha1(h + struct.pack('<I', 0)).digest()
    b1 = bytes(x ^ 0x36 for x in hf) + b'\x36' * 44; b2 = bytes(x ^ 0x5c for x in hf) + b'\x5c' * 44
    key = (hashlib.sha1(b1).digest() + hashlib.sha1(b2).digest())[:16]
    ver = os.urandom(16)
    encVer = aes(key, modes.ECB(), ver); encVH = aes(key, modes.ECB(), hashlib.sha1(ver).digest() + b'\0' * 12)
    csp = 'Microsoft Enhanced RSA and AES Cryptographic Provider\0'.encode('utf-16le')
    hdr = struct.pack('<IIIIIIII', 0x24, 0, 0x660E, 0x8004, 128, 0x18, 0, 0) + csp
    info = struct.pack('<HHI', 3, 2, 0x24) + struct.pack('<I', len(hdr)) + hdr + struct.pack('<I', 16) + salt + encVer + struct.pack('<I', 20) + encVH
    pkg = struct.pack('<Q', len(plain)) + aes(key, modes.ECB(), plain + b'\0' * ((16 - len(plain) % 16) % 16))
    write_cfb(dst, info, pkg)
    print(f'{os.path.basename(dst)}: Standard 加密，密碼 {pw}')


def encrypt_agile(src, dst, pw, spin=100000):
    """Excel 2010+ 的「Agile」加密（[MS-OFFCRYPTO] 2.3.4.10–2.3.4.15），AES-256-CBC + SHA-512。"""
    plain = open(src, 'rb').read()
    H = lambda b: hashlib.sha512(b).digest()
    fix = lambda b, n: b[:n] if len(b) >= n else b + b'\x36' * (n - len(b))
    secret = os.urandom(32); kd_salt = os.urandom(16); ek_salt = os.urandom(16)
    # 內容：每 4096 位元組一段，各自的 IV
    out = b''
    for i in range(0, len(plain), 4096):
        seg = plain[i:i + 4096]; seg += b'\0' * ((16 - len(seg) % 16) % 16)
        iv = fix(H(kd_salt + struct.pack('<I', i // 4096)), 16)
        out += aes(secret, modes.CBC(iv), seg)
    pkg = struct.pack('<Q', len(plain)) + out
    # 由密碼產生的金鑰
    h = H(ek_salt + pw.encode('utf-16le'))
    for i in range(spin): h = H(struct.pack('<I', i) + h)
    bk = lambda block: fix(H(h + block), 32)
    iv = fix(ek_salt, 16)
    vin = os.urandom(16)
    e_vin = aes(bk(bytes.fromhex('fea7d2763b4b9e79')), modes.CBC(iv), vin)
    e_vh = aes(bk(bytes.fromhex('d7aa0f6d3061344e')), modes.CBC(iv), H(vin))
    e_key = aes(bk(bytes.fromhex('146e0be7abacd0d6')), modes.CBC(iv), secret)
    # 資料完整性 HMAC（軟體不檢查，但 Excel 需要）
    hk = os.urandom(64)
    iv1 = fix(H(kd_salt + bytes.fromhex('5fb2ad010cb9e1f6')), 16)
    iv2 = fix(H(kd_salt + bytes.fromhex('a0677f02b22c8433')), 16)
    e_hk = aes(secret, modes.CBC(iv1), hk)
    e_hv = aes(secret, modes.CBC(iv2), hmac.new(hk, pkg, hashlib.sha512).digest())
    b = lambda x: base64.b64encode(x).decode()
    xml = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n'
           '<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password">'
           f'<keyData saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="{b(kd_salt)}"/>'
           f'<dataIntegrity encryptedHmacKey="{b(e_hk)}" encryptedHmacValue="{b(e_hv)}"/>'
           '<keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">'
           f'<p:encryptedKey spinCount="{spin}" saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="{b(ek_salt)}" '
           f'encryptedVerifierHashInput="{b(e_vin)}" encryptedVerifierHashValue="{b(e_vh)}" encryptedKeyValue="{b(e_key)}"/>'
           '</keyEncryptor></keyEncryptors></encryption>')
    info = struct.pack('<HHI', 4, 4, 0x40) + xml.encode('utf-8')
    write_cfb(dst, info, pkg)
    print(f'{os.path.basename(dst)}: Agile 加密，密碼 {pw}')


# ---------- 系統原始資料（JMSSAL 出貨、JMSSBK 退貨）：英文欄位，W／V 欄是實際日期 ----------
SAL_FIELDS = [('DELIVNO', 'C', 10, 0), ('DELIVORD', 'C', 2, 0), ('CODE', 'C', 2, 0), ('STYLE', 'C', 15, 0), ('COLO', 'C', 2, 0), ('UNIT_NM', 'C', 2, 0),
              ('TRAN_RATE', 'N', 4, 0), ('PRICE', 'N', 10, 1), ('OUTPRICE', 'N', 10, 1), ('PRC', 'N', 10, 1), ('OUTQTY', 'N', 8, 1), ('UNIT', 'C', 1, 0),
              ('SALEGET', 'N', 12, 1), ('RECEIVE', 'N', 12, 1), ('CUT', 'L', 1, 0), ('TOTBKPAY', 'N', 12, 1), ('PAY', 'L', 1, 0), ('BUY', 'L', 1, 0),
              ('ID', 'C', 6, 0), ('SNAME', 'C', 20, 0), ('AMOUNT', 'N', 12, 0), ('EMPNO', 'C', 3, 0), ('DELIVDATE', 'C', 7, 0)]
BK_FIELDS = [('DELIVNO', 'C', 10, 0), ('SERIES', 'C', 4, 0), ('DELIVORD', 'C', 2, 0), ('CODE', 'C', 2, 0), ('STYLE', 'C', 15, 0), ('COLO', 'C', 2, 0), ('UNIT_NM', 'C', 2, 0),
             ('TRAN_RATE', 'N', 4, 0), ('PRICE', 'N', 10, 1), ('OUTPRICE', 'N', 10, 1), ('OUTQTY', 'N', 8, 1), ('UNIT', 'C', 1, 0), ('SALEGET', 'N', 12, 1),
             ('RECEIVE', 'N', 12, 1), ('TOTBKPAY', 'N', 12, 1), ('PAY', 'L', 1, 0), ('HOLD', 'L', 1, 0), ('ID', 'C', 6, 0), ('SNAME', 'C', 20, 0),
             ('AMOUNT', 'N', 12, 0), ('EMPNO', 'C', 3, 0), ('DELIVDATE', 'C', 7, 0)]
RAW_CUSTS = [('2T06', '甲商行'), ('5X03', '乙公司'), ('3A11', '丙店'), ('7K02', '丁行')]


def raw_rows():
    """回傳 (出貨列, 退貨列)，每列是 dict。114/09～114/11；單號 11411… 的單有一部分實際在 10/30、10/31 出貨。"""
    random.seed(7)
    sal, bk = [], []
    no = 0
    for ym in (11409, 11410, 11411):
        for k in range(40):
            no += 1
            cid, name = random.choice(RAW_CUSTS)
            day = random.randint(1, 28)
            date = ym * 100 + day
            if ym == 11411 and k < 10: date = 11410 * 100 + 30 + (k % 2)   # 11 月的單號，10 月底就出貨
            delivno = f'{ym}{no:05d}'
            for line in range(1, random.randint(2, 3) + 1):
                cat, pat, sizes, price = random.choice(PRODUCTS[:5])
                sku = pat.format(random.choice(sizes))
                dozen = random.random() < 0.5
                q = random.choice([0.5, 1, 2]) if dozen else random.randint(1, 10)
                amt = round(q * price * (12 if dozen else 1), 1)
                sal.append(dict(DELIVNO=delivno, DELIVORD=f'{line:02d}', CODE=cat, STYLE=sku, COLO=random.choice(COLORS[:2]), UNIT_NM='打' if dozen else '件',
                                TRAN_RATE=12 if dozen else 1, PRICE=round(price * (12 if dozen else 1) * 0.7, 1), OUTPRICE=price * (12 if dozen else 1), PRC=0.0, OUTQTY=q,
                                UNIT='2' if dozen else '1', SALEGET=amt, RECEIVE=0.0, CUT=False, TOTBKPAY=0.0, PAY=False, BUY=False, ID=cid, SNAME=name,
                                AMOUNT=0, EMPNO='22', DELIVDATE=str(date)))
    for i in range(6):   # 退貨：9 月單號但 10 月 2 日才退回 2 筆
        ym = 11409 + (i // 2)
        date = (11410 * 100 + 2) if i < 2 else ym * 100 + 15
        cid, name = RAW_CUSTS[i % 4]
        bk.append(dict(DELIVNO=f'{ym}9{i:04d}', SERIES='', DELIVORD='01', CODE='54', STYLE='5401-M', COLO='01', UNIT_NM='件', TRAN_RATE=1, PRICE=105.0,
                       OUTPRICE=150.0, OUTQTY=2.0, UNIT='1', SALEGET=300.0, RECEIVE=0.0, TOTBKPAY=0.0, PAY=False, HOLD=True, ID=cid, SNAME=name,
                       AMOUNT=300, EMPNO='21', DELIVDATE=str(date)))
    return sal, bk


def write_dbf(path, fields, rows, deleted=()):
    """dBase III 檔，中文用 Big5（和系統匯出的 DBF 一樣）。deleted：要標成已刪除的列號。"""
    rec_len = 1 + sum(f[2] for f in fields)
    head_len = 32 + 32 * len(fields) + 1
    out = bytearray(struct.pack('<BBBBIHH20x', 0x03, 126, 10, 30, len(rows), head_len, rec_len))
    for name, typ, ln, dec in fields:
        out += name.encode('ascii').ljust(11, b'\0') + typ.encode() + b'\0' * 4 + bytes([ln, dec]) + b'\0' * 14
    out += b'\r'
    for i, r in enumerate(rows):
        out += b'*' if i in deleted else b' '
        for name, typ, ln, dec in fields:
            v = r[name]
            if typ == 'C': b = str(v).encode('big5').ljust(ln, b' ')[:ln]
            elif typ == 'L': b = b'T' if v else b'F'
            else: b = (f'{v:.{dec}f}' if dec else f'{int(v)}').rjust(ln).encode()
            out += b
    out += b'\x1a'
    open(path, 'wb').write(bytes(out))


def write_raw_xlsx(path, sheet, fields, rows):
    """像 WPS 把 DBF 另存成 Excel：工作表名稱是檔名、英文表頭、文字欄位存成文字。"""
    wb = openpyxl.Workbook(); s = wb.active; s.title = sheet
    s.append([f[0] for f in fields])
    for r in rows: s.append([r[f[0]] for f in fields])
    wb.save(path)


def make_raw(fx):
    sal, bk = raw_rows()
    write_dbf(os.path.join(fx, 'JMSSAL.DBF'), SAL_FIELDS, sal + [dict(sal[0], DELIVNO='1141199999')], deleted={len(sal)})
    write_dbf(os.path.join(fx, 'JMSSBK.DBF'), BK_FIELDS, bk)
    write_raw_xlsx(os.path.join(fx, 'JMSSAL.xlsx'), 'JMSSAL', SAL_FIELDS, sal)
    write_raw_xlsx(os.path.join(fx, 'JMSSBK.xlsx'), 'JMSSBK', BK_FIELDS, bk)
    print(f'JMSSAL／JMSSBK（.DBF 與 .xlsx）: {len(sal)} 筆出貨（DBF 另有 1 筆已刪除）、{len(bk)} 筆退貨')



def raw_add_rows():
    """「加入新資料」用的第二次匯出（114/11/01～114/12/20）：
    - 11411 的單全部再出現一次，但少了一張（系統裡作廢了）
    - 其中一張系統事後把業務員改成 23（網站要保留原本的 22）、另一張數量改了
    - 新增 5 張 11412 的單；退貨新增 1 張
    回傳 (出貨列, 退貨列, 說明)"""
    sal, bk = raw_rows()
    old = [r for r in sal if r['DELIVNO'].startswith('11411') and int(r['DELIVDATE']) >= 1141101]
    orders = sorted({r['DELIVNO'] for r in old})
    gone, rep_changed, qty_changed = orders[0], orders[1], orders[2]
    add = [dict(r) for r in old if r['DELIVNO'] != gone]
    for r in add:
        if r['DELIVNO'] == rep_changed: r['EMPNO'] = '23'
    q = next(r for r in add if r['DELIVNO'] == qty_changed); q['OUTQTY'] = q['OUTQTY'] + 1; q['SALEGET'] = round(q['SALEGET'] + 100, 1)
    random.seed(11)
    for k in range(5):
        cid, name = random.choice(RAW_CUSTS)
        for line in (1, 2):
            add.append(dict(old[0], DELIVNO=f'11412{900 + k:05d}', DELIVORD=f'{line:02d}', ID=cid, SNAME=name, OUTQTY=1.0, SALEGET=500.0, DELIVDATE=str(1141201 + k * 4)))
    bk_add = [dict(bk[0], DELIVNO='1141290001', DELIVDATE='1141215', SALEGET=200.0)]
    info = dict(gone=gone, rep_changed=rep_changed, qty_changed=qty_changed, new_sales=10, new_orders=5, upd=len(orders) - 1)
    return add, bk_add, info


def make_raw_add(fx):
    add, bk_add, info = raw_add_rows()
    write_dbf(os.path.join(fx, 'add', 'JMSSAL.DBF'), SAL_FIELDS, add)
    write_dbf(os.path.join(fx, 'add', 'JMSSBK.DBF'), BK_FIELDS, bk_add)
    print(f"加入新資料用的 JMSSAL／JMSSBK: {len(add)} 筆出貨、{len(bk_add)} 筆退貨（作廢 {info['gone']}、改業務員 {info['rep_changed']}）")


# ---- 廠商進貨 JMSINC／退回廠商 JMSIBK（假的）----
# 欄位順序照使用者給的範本；DBF 裡成本、數量、品項總額、廠商的英文欄名還不知道，故意用網站不認得的名字（X…），測試「依位置對欄」
INC_FIELDS = [('DELIVNO', 'C', 9, 0), ('DELIVORD', 'C', 2, 0), ('CODE', 'C', 2, 0), ('STYLE', 'C', 15, 0), ('COLO', 'C', 2, 0), ('UNIT_NM', 'C', 2, 0),
              ('TRAN_RATE', 'N', 4, 0), ('PRICE', 'N', 10, 1), ('XCOST', 'N', 10, 1), ('XQTY', 'N', 8, 0), ('UNIT', 'C', 1, 0), ('XGET', 'N', 12, 0),
              ('RECDATE', 'C', 7, 0), ('RECEIVE', 'N', 12, 0), ('TOTBKPAY', 'N', 12, 0), ('PAY', 'L', 1, 0), ('CNFLAG', 'C', 1, 0), ('NRCHKDATE', 'C', 7, 0),
              ('NRRANGE', 'N', 4, 0), ('ALLOW', 'N', 4, 0), ('XID', 'C', 6, 0), ('XNAME', 'C', 20, 0), ('AMOUNT', 'N', 12, 0), ('DELIVDATE', 'C', 7, 0)]
IBK_FIELDS = INC_FIELDS[:1] + [('SERIES', 'C', 4, 0)] + INC_FIELDS[1:]
INC_HEAD = ['進貨單號', 'DELIVORD', '商品類別', '商品代號', '顏色代號', '單位', 'TRAN_RATE', '單價', '成本', '數量', '單位(數字)', '品項總額', 'RECDATE', 'RECEIVE',
            'TOTBKPAY', 'PAY', 'CNFLAG', 'NRCHKDATE', 'NRRANGE', 'ALLOW', '廠商代號', '廠商名', '進貨總額', '實際打單日期']
IBK_HEAD = ['退貨單號', 'SERIES'] + INC_HEAD[1:-1] + ['打單日期']
VENDS = [('F01', '晨星織造'), ('F02', '和風針織'), ('F05', '巧手車縫')]


def buy_rows(seed=21, months=(11409, 11410, 11411), start=0):
    """回傳 (進貨列, 退回列)。每列 dict，鍵是 DBF 欄名。一半打（12 件）一半件。"""
    random.seed(seed)
    inc, bk = [], []
    no = start
    for ym in months:
        for k in range(6):
            no += 1
            vid, vn = VENDS[k % 3]
            date = ym * 100 + random.randint(1, 28)
            ordno = f'{ym}{no:04d}'
            lines = []
            for ln in range(1, random.randint(2, 4) + 1):
                cat, pat, sizes, price = random.choice(PRODUCTS[:5])
                dozen = random.random() < 0.5
                q = random.randint(5, 40)
                cost = round(price * 0.45 * (12 if dozen else 1))
                lines.append(dict(DELIVNO=ordno, DELIVORD=f'{ln:02d}', CODE=cat, STYLE=pat.format(random.choice(sizes)), COLO=random.choice(COLORS), UNIT_NM='打' if dozen else '件',
                                  TRAN_RATE=12, PRICE=0, XCOST=cost, XQTY=q, UNIT='2' if dozen else '1', XGET=cost * q, RECDATE='', RECEIVE=0, TOTBKPAY=0, PAY=False,
                                  CNFLAG='', NRCHKDATE='', NRRANGE=0, ALLOW=0, XID=vid, XNAME=vn, AMOUNT=0, DELIVDATE=str(date)))
            lines[0]['AMOUNT'] = sum(x['XGET'] for x in lines)
            inc += lines
        vid, vn = VENDS[ym % 3]
        bk.append(dict(inc[-1], DELIVNO=f'{ym}9{no:03d}', SERIES='', DELIVORD='01', XQTY=2, XGET=inc[-1]['XCOST'] * 2, AMOUNT=inc[-1]['XCOST'] * 2, XID=vid, XNAME=vn, DELIVDATE=str(ym * 100 + 25)))
    return inc, bk


def buy_expect(inc, bk):
    pcs = lambda r: r['XQTY'] * 12 if r['UNIT'] == '2' else r['XQTY']
    return dict(nIn=len(inc), nBk=len(bk), inA=sum(r['XGET'] for r in inc), bkA=sum(r['XGET'] for r in bk), inP=sum(pcs(r) for r in inc), orders=len({r['DELIVNO'] for r in inc}))


def write_buy_template_xlsx(path, inc, bk_mode=False):
    """像使用者給的範本：中文表頭、工作表1"""
    wb = openpyxl.Workbook(); s = wb.active; s.title = '工作表1'
    head = IBK_HEAD if bk_mode else INC_HEAD
    keys = [f[0] for f in (IBK_FIELDS if bk_mode else INC_FIELDS)]
    s.append(head)
    for r in inc: s.append([r.get(k, '') if k != 'PAY' else bool(r[k]) for k in keys])
    wb.save(path)


def make_buy(fx):
    inc, bk = buy_rows()
    write_dbf(os.path.join(fx, 'JMSINC.DBF'), INC_FIELDS, inc)
    write_dbf(os.path.join(fx, 'JMSIBK.DBF'), IBK_FIELDS, [dict(r, SERIES='') for r in bk])
    # 第二次（範本格式的 Excel）：114/11 的單再出現一次但少一張（作廢）、其中一張數量改了；新增 114/12 的單
    inc2, bk2 = buy_rows(seed=33, months=(11412,), start=100)
    old = [dict(r) for r in inc if r['DELIVNO'].startswith('11411')]
    gone = sorted({r['DELIVNO'] for r in old})[0]
    old = [r for r in old if r['DELIVNO'] != gone]
    old[0]['XQTY'] += 1; old[0]['XGET'] = old[0]['XCOST'] * old[0]['XQTY']
    write_buy_template_xlsx(os.path.join(fx, 'add', 'buy_add.xlsx'), old + inc2)
    print(f'JMSINC／JMSIBK: {len(inc)} 筆進貨、{len(bk)} 筆退回；第二次 {len(old) + len(inc2)} 筆（作廢 {gone}）')
    return inc, bk


def buy_final():
    """兩次合併後（不刪作廢的單）的期望值"""
    inc, bk = buy_rows()
    inc2, _ = buy_rows(seed=33, months=(11412,), start=100)
    old = [dict(r) for r in inc if r['DELIVNO'].startswith('11411')]
    gone = sorted({r['DELIVNO'] for r in old})[0]
    old = [r for r in old if r['DELIVNO'] != gone]
    old[0]['XQTY'] += 1; old[0]['XGET'] = old[0]['XCOST'] * old[0]['XQTY']
    keep_del = [r for r in inc if not (r['DELIVNO'].startswith('11411') and r['DELIVNO'] != gone)]
    return dict(keep=buy_expect(keep_del + old + inc2, bk), drop=buy_expect([r for r in keep_del if r['DELIVNO'] != gone] + old + inc2, bk), gone=gone,
                new=len({r['DELIVNO'] for r in inc2}), upd=len({r['DELIVNO'] for r in old}))


def recv_expect():
    """應收帳款假資料的期望值：每位客戶每月 應收 = 那個月（依實際日期）的出貨金額，退貨 = 退貨金額，折讓 6%，實收 = 應收淨額去掉尾數（百位以下）。
    故意讓 3A11 在 114/10 的實收少 10 元（對不上），7K02 在 114/11 的應收多打 500（和銷售資料不同）。"""
    sal, bk = raw_rows()
    out = []
    for ym in (11409, 11410, 11411):
        for code, name in RAW_CUSTS:
            s = round(sum(r['SALEGET'] for r in sal if r['ID'] == code and int(r['DELIVDATE']) // 100 == ym))
            rt = round(sum(r['SALEGET'] for r in bk if r['ID'] == code and int(r['DELIVDATE']) // 100 == ym))
            if not s: continue
            ar = s + (500 if (code, ym) == ('7K02', 11411) else 0)
            disc = round((ar - rt) * 0.06)
            due = ar - rt - disc
            paid = due // 100 * 100
            tail = due - paid                       # 尾數放在「其他」
            if (code, ym) == ('3A11', 11410): paid -= 10   # 故意對不上
            if (code, ym) == ('5X03', 11409):   # 分兩次付：第二行代號寫「-------」（續行），兩行合起來才對得上
                out.append(dict(ym=ym, code=code, name=name, ar=ar, ret=rt, disc=disc, other=tail, paid=paid - 1000))
                out.append(dict(ym=ym, code=code, name=name, ar=0, ret=0, disc=0, other=0, paid=1000, cont=True))
                continue
            out.append(dict(ym=ym, code=code, name=name, ar=ar, ret=rt, disc=disc, other=tail, paid=paid))
    return out


def make_recv(fx):
    """照使用者的「客戶應收帳款明細表」排版：每月一張，左邊一塊（新竹）、右邊並排一塊（中部，從 AG 欄開始），標題＋表頭＋客戶列＋總計。"""
    from openpyxl import Workbook
    rows = recv_expect()
    wb = Workbook(); wb.remove(wb.active)
    heads = ['代號', '客戶名稱', '應收帳款', '退貨金額', '補價金額', '折率金額', '稅金', '其他', '實收金額', '備註', '', '前先入(+)', '前溢入(+)', '溢入(-)', '保留(+)', '不足(+)', '多入(-)', '運金(+)']
    for ym in (11409, 11410, 11411):
        ws = wb.create_sheet(f'{ym % 100}月')
        for off, region, rep, codes in ((1, '新竹', '22', ('2T06', '5X03')), (33, '中部', '21', ('3A11', '7K02'))):
            ws.cell(1, off, f'{ym // 100}    年  {ym % 100:02d} 月       客戶應收帳款明細表      {region}      地區 / 業務員: {rep}')
            for i, h in enumerate(heads): ws.cell(3, off + i, h)
            r = 4
            for x in rows:
                if x['ym'] != ym or x['code'] not in codes: continue
                vals = ['-------' if x.get('cont') else x['code'], '' if x.get('cont') else x['name'], x['ar'] or None, x['ret'] or None, None, x['disc'] or None, None, x['other'] or None, x['paid'], '前不足$10' if x['code'] == '3A11' else ('第二次付款' if x.get('cont') else None)]
                for i, val in enumerate(vals): ws.cell(r, off + i, val)
                r += 1
            ws.cell(r, off, '9Z99'); ws.cell(r, off + 1, '空白樣板列')  # 只有代號、沒有金額的列要略過
            ws.cell(r + 2, off, '總計')
            ws.cell(r + 3, off, '-------')
    path = os.path.join(fx, 'recv.xlsx'); wb.save(path)
    encrypt_agile(path, os.path.join(fx, 'recv_enc.xlsx'), 'ar123', spin=1000)
    print(f'應收帳款明細表（recv.xlsx、有密碼 ar123 的 recv_enc.xlsx）: {len(rows)} 筆')


def make_dated_master(path):
    """總表更新工具加上實際日期欄之後的總表：中文表頭，原始進貨表最後有「實際出貨日期」、原始退貨表有「實際退貨日期」。內容和 raw_rows() 一樣。"""
    sal, bk = raw_rows()
    wb = openpyxl.Workbook(); wb.active.title = '樞紐'
    s = wb.create_sheet('原始進貨表')
    s.append(['出貨日期', '商品類別', '商品代號', '顏色代號', '單位', '單價', '售價', '數量', '單位(數字)', '品項總額', '客戶代號', '客戶名', '業務員', '實際出貨日期'])
    for r in sal: s.append([r['DELIVNO'], r['CODE'], r['STYLE'], r['COLO'], r['UNIT_NM'], r['PRICE'], r['OUTPRICE'], r['OUTQTY'], int(r['UNIT']), r['SALEGET'], r['ID'], r['SNAME'], int(r['EMPNO']), r['DELIVDATE']])
    t = wb.create_sheet('原始退貨表')
    t.append(['退貨單號', '商品類別', '商品代號', '顏色代號', '單位', '單價', '售價', '數量', '單位(數字)', '退貨金額', '客戶代號', '客戶名', '業務員', '實際退貨日期'])
    for r in bk: t.append([r['DELIVNO'], r['CODE'], r['STYLE'], r['COLO'], r['UNIT_NM'], r['PRICE'], r['OUTPRICE'], r['OUTQTY'], int(r['UNIT']), r['SALEGET'], r['ID'], r['SNAME'], int(r['EMPNO']), r['DELIVDATE']])
    wb.save(path)
    print(f'{os.path.basename(path)}: 有實際日期欄的總表')

def make_cust(fx):
    # 假的客戶資料表：前面兩張別的工作表，最後一張「ALL」（A 業務、B 代碼、C 客戶名、D 全名、E 地址和電話、F 負責人、G 其他聯絡人）
    wb = openpyxl.Workbook()
    wb.active.title = '南區'; wb.active.append(['隨便', '的表'])
    wb.create_sheet('北區').append(['x'])
    ws = wb.create_sheet('ALL')
    ws.append(['業務代碼', '客戶代碼', '客戶名', '客戶全名', '地址電話', '負責人', '其他聯絡人'])
    ws.append([21, 'ZT001', '測試商行', '測試商行有限公司', '高雄市三民區測試路12號 07-2345678', '王大明', '李小美'])
    ws.append([22, 'ZT002', '假的百貨', '假的百貨股份有限公司', '(04)2312-3456 台中市西屯區假的路100號5樓', '陳先生', ''])
    ws.append([None, None, None, None, None, None, None])
    ws.append([23, 'ZT003', '只有名字', '', '', '', ''])
    wb.save(os.path.join(fx, 'cust_book.xlsx'))


def make_fin(fx):
    # 假的年報（數字都是編的）：年報表（113、114 年，職工薪津紅字 = 推估）、應收帳款總表（兩個業務區塊 + TOTAL）、費用
    from openpyxl.styles import Font
    wb = openpyxl.Workbook()
    ws = wb.active; ws.title = '年報表'
    ws['C3'], ws['E3'], ws['G3'], ws['I3'], ws['K3'] = 110, 111, 112, 113, 114
    rows = [('營業收入', None, 10000, 1, 12000, 1), ('   退貨', None, 500, .05, 600, .05), ('營業成本', None, 7800, .78, 9000, .75), ('   退貨成本', None, 312, .03, 360, .03),
            ('銷貨折讓', None, 700, .07, 800, .07), ('營業毛利', None, 1012, .1, 2200, .18), ('營業費用', None, 900, .09, 1000, .08), ('職工薪津', None, 600, .06, 650, .05),
            ('印刷費用', None, 100, .01, 120, .01), ('運費', None, None, None, None, None), (None, '鐵快貨運', 120, .01, 130, .01), (None, '新竹貨運', 80, .01, 100, .01), ('營業淨利', None, 112, .01, 1200, .1)]
    for i, (a, b, v1, p1, v2, p2) in enumerate(rows):
        r = 4 + i
        if a: ws.cell(r, 1, a)
        if b: ws.cell(r, 2, b)
        if v1 is not None: ws.cell(r, 9, v1); ws.cell(r, 10, p1)
        if v2 is not None: ws.cell(r, 11, v2); ws.cell(r, 12, p2)
    ws['I11'].font = Font(color='FFFF0000')
    ws2 = wb.create_sheet('應收帳款總表')
    for col, y in [(1, '110年'), (10, '111年'), (19, '112年'), (28, '113年'), (37, '114年')]: ws2.cell(2, col, y)
    hdr = ['應收帳款', '退貨金額', '補價金額', '折率金額', '稅金', '其他', '實收金額', '調整項']
    for base, title, vals113, vals114 in [(4, '02 / 台北地區', [6000, 300, 100, 300, 280, -10, 5600, 0], [7000, 360, 120, 330, 320, 5, 6500, 10]),
                                           (9, '小賣', [4000, 200, 80, 220, 175, 3, 3700, -2], [5000, 240, 90, 260, 220, 0, 4600, 0]),
                                           (14, '14 / 新竹地區', [0] * 8, [0] * 8)]:
        for col, vals in [(28, vals113), (37, vals114)]:
            ws2.cell(base, col, title)
            for k, h in enumerate(hdr): ws2.cell(base + 1, col + k, h); ws2.cell(base + 2, col + k, vals[k])
    ws2.cell(20, 28, 'TOTAL')
    for k, h in enumerate(hdr): ws2.cell(21, 28 + k, h); ws2.cell(22, 28 + k, 999999)
    ws3 = wb.create_sheet('費用')
    for col, y in [(3, 111), (5, 112), (7, 113), (9, 114), (11, 115)]: ws3.cell(2, col, y)
    for i, (n, v) in enumerate([('印刷甲', 60), ('印刷乙', 40), ('汽車丙', 30), ('鐵快貨運', 120), ('某某雜支', 5)]):
        ws3.cell(3 + i, 7, n); ws3.cell(3 + i, 8, v)
    wb.save(os.path.join(fx, 'fin_book.xlsx'))


if __name__ == '__main__':
    os.makedirs(FX, exist_ok=True)
    p = lambda n: os.path.join(FX, n)
    make_xlsx(p('plain.xlsx'), 30)
    make_xlsx(p('mid_plain.xlsx'), 1500)
    make_month_xlsx(p('month.xlsx'))
    make_class_xlsx(p('class.xlsx'))
    make_raw(FX)
    os.makedirs(os.path.join(FX, 'add'), exist_ok=True)
    make_raw_add(FX)
    make_buy(FX)
    make_dated_master(p('master_dated.xlsx'))
    make_recv(FX)
    make_cust(FX)
    make_fin(FX)
    encrypt_agile(p('class.xlsx'), p('class_agile.xlsx'), AGILE_PW)
    encrypt_agile(p('month.xlsx'), p('month_agile.xlsx'), AGILE_PW)
    encrypt_agile(p('plain.xlsx'), p('agile.xlsx'), AGILE_PW)
    encrypt_standard(p('plain.xlsx'), p('standard.xlsx'), STANDARD_PW)
    encrypt_standard(p('mid_plain.xlsx'), p('mid_standard.xlsx'), STANDARD_PW)
    if '--big' in sys.argv:
        make_xlsx(p('big_plain.xlsx'), 5000)
        encrypt_agile(p('big_plain.xlsx'), p('big_agile.xlsx'), AGILE_PW)
