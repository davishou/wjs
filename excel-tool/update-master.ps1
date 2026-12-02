# 總表更新工具：把 JMSSAL（進貨）、JMSSBK（退貨）的新資料併進總表。
# 用 Excel 本身來改，樞紐分析、Power Pivot、表格都不會被破壞；原本的總表不會被修改，結果另存新檔。
#
# 一般使用：雙擊「更新總表.cmd」，依序選檔案即可。
# 原始資料最後一欄的實際日期（DELIVDATE）會寫進總表「實際出貨日期」「實際退貨日期」欄（公式欄右邊），已經在總表的單也會補上。
# 測試用（不跳視窗）：update-master.ps1 -NoUI -Master 總表.xlsx -Sales JMSSAL.dbf -Returns JMSSBK.dbf -Out 新總表.xlsx
#
# 加 -Vendor = 「更新廠商總表」（2026-12-02）：把 JMSINC（廠商進貨）／JMSIBK（退回廠商）併進「廠商進貨總表」。
#   這時 -Sales 是 JMSINC、-Returns 是 JMSIBK；總表裡依表頭自己找工作表（第 1 列有「廠商代號」「廠商名」的那張），
#   進貨和退回廠商可以在不同的檔案：總表裡找不到那一種的工作表就跳過。沒有業務員，所以不做業務員保留、業務交接、對照表、AR2。
param(
  [string]$Master, [string]$Sales, [string]$Returns, [string]$Out,
  [switch]$Vendor,
  [string]$MasterPassword,   # 只給自動測試用；平常由 Excel 自己跳出密碼視窗
  [switch]$NoUI, [switch]$NoRefresh,
  [switch]$RemoveMissing,   # 只給自動測試用：不跳視窗，直接刪除系統裡已經沒有的單
  [string]$FindIn, [string]$SmokeShot   # 只給自動測試用：列出會自動選到的檔案／把確認視窗存成圖片
)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$INV = [Globalization.CultureInfo]::InvariantCulture
$xlUp = -4162; $xlManual = -4135

# 原始資料的欄位（依位置對應總表 A 欄起）。最後一欄 DELIVDATE（實際出貨／退貨日期）另外寫進總表公式欄右邊的「實際出貨日期」「實際退貨日期」欄
$KINDS = [ordered]@{
  sales = @{ Label = '進貨'; Sheet = '原始進貨表'; Key = '出貨單號'; NRaw = 22; Cust = 19; Name = 20; Sku = 4; Color = 5; Cat = 3; DateHead = '實際出貨日期'
    Head = @('DELIVNO', 'DELIVORD', 'CODE', 'STYLE', 'COLO', 'UNIT_NM', 'TRAN_RATE', 'PRICE', 'OUTPRICE', 'PRC', 'OUTQTY', 'UNIT', 'SALEGET', 'RECEIVE', 'CUT', 'TOTBKPAY', 'PAY', 'BUY', 'ID', 'SNAME', 'AMOUNT', 'EMPNO') }
  returns = @{ Label = '退貨'; Sheet = '原始退貨表'; Key = '退貨單號'; NRaw = 21; Cust = 18; Name = 19; Sku = 5; Color = 6; Cat = 4; DateHead = '實際退貨日期'
    Head = @('DELIVNO', 'SERIES', 'DELIVORD', 'CODE', 'STYLE', 'COLO', 'UNIT_NM', 'TRAN_RATE', 'PRICE', 'OUTPRICE', 'OUTQTY', 'UNIT', 'SALEGET', 'RECEIVE', 'TOTBKPAY', 'PAY', 'HOLD', 'ID', 'SNAME', 'AMOUNT', 'EMPNO') }
}

if ($Vendor) {
  # JMSINC／JMSIBK 依位置對應廠商總表 A 欄起（使用者的廠商進貨總表：A 進貨日期（單號）、B DELIVORD、C 商品類別 … U 廠商代號、V 廠商名、W 進貨總額，X 起是公式）。
  # DBF 的英文欄名有幾個還沒確認，所以只檢查 Must 裡的幾欄；最後一欄 DELIVDATE 寫進原始資料緊接著的下一欄「打單日期」（進貨 X、退回廠商 Y；2026-12-02 使用者指定，公式欄在它右邊）
  $KINDS = [ordered]@{
    sales = @{ Label = '廠商進貨'; Src = 'JMSINC'; NRaw = 23; Rep = -1; DateHead = '打單日期'; DateAlt = @('打單日期', '實際打單日期', '實際進貨日期')
      Head = @('DELIVNO', 'DELIVORD', 'CODE', 'STYLE', 'COLO', 'UNIT_NM', 'TRAN_RATE', 'PRICE', 'INPRICE', 'INQTY', 'UNIT', 'SALEGET', 'RECDATE', 'RECEIVE', 'TOTBKPAY', 'PAY', 'CNFLAG', 'NRCHKDATE', 'NRRANGE', 'ALLOW', 'ID', 'SNAME', 'AMOUNT')
      Must = @('DELIVNO', 'DELIVORD', 'STYLE', 'SALEGET', 'ID', 'SNAME', 'AMOUNT') }
    returns = @{ Label = '退回廠商'; Src = 'JMSIBK'; NRaw = 24; Rep = -1; DateHead = '打單日期'; DateAlt = @('打單日期', '實際打單日期', '實際退貨日期', '實際退回日期')
      Head = @('DELIVNO', 'SERIES', 'DELIVORD', 'CODE', 'STYLE', 'COLO', 'UNIT_NM', 'TRAN_RATE', 'PRICE', 'INPRICE', 'INQTY', 'UNIT', 'SALEGET', 'RECDATE', 'RECEIVE', 'TOTBKPAY', 'PAY', 'CNFLAG', 'NRCHKDATE', 'NRRANGE', 'ALLOW', 'ID', 'SNAME', 'AMOUNT')
      Must = @('DELIVNO', 'SERIES', 'DELIVORD', 'STYLE', 'SALEGET', 'ID', 'SNAME', 'AMOUNT') }
  }
}
$TOOLNAME = if ($Vendor) { '廠商總表更新工具' } else { '總表更新工具' }
$MASTERWORD = if ($Vendor) { '廠商總表' } else { '總表' }

function Say([string]$m) { Write-Host ('[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $m) }
function Rng($ws, $r1, $c1, $r2, $c2) { , $ws.Range($ws.Cells.Item($r1, $c1), $ws.Cells.Item($r2, $c2)) }   # 前面的逗號：不要讓 PowerShell 把範圍拆成一格一格
# 讀範圍的值，一律回傳 1 起算的二維陣列（單一格時 Excel 會回傳單一值）
function Get-Values($range) {
  $v = $range.Value2
  if ($v -is [Array]) { return , $v }
  $a = [Array]::CreateInstance([object], [int[]]@(1, 1), [int[]]@(1, 1)); $a.SetValue($v, 1, 1)
  return , $a
}
function Txt($v) { if ($null -eq $v) { '' } elseif ($v -is [double]) { $v.ToString($INV) } else { [string]$v } }
# 單號：去掉前後空白；若被存成數字也轉回文字
function Key($v) { if ($null -eq $v) { '' } elseif ($v -is [double]) { $v.ToString('0', $INV) } else { ([string]$v).Trim() } }
# 比對重複用：空白和 0 視為相同、文字的 "1" 和數字 1 視為相同
function Norm($v) {
  if ($null -eq $v) { return '' }
  if ($v -is [bool]) { if ($v) { return 'T' } else { return 'F' } }
  if ($v -is [double]) { $d = $v }
  else {
    $s = ([string]$v).Trim()
    if ($s -eq '') { return '' }
    $d = 0.0
    if (-not ($s -match '^-?\d+(\.\d+)?$' -and [double]::TryParse($s, [Globalization.NumberStyles]::Float, $INV, [ref]$d))) { return $s }
  }
  if ($d -eq 0) { return '' }
  return [math]::Round($d, 6).ToString('R', $INV)
}
function SigRow($row, $n) { $p = New-Object string[] $n; for ($c = 0; $c -lt $n; $c++) { $p[$c] = Norm $row[$c] }; [string]::Join([char]31, $p) }
function Sig2D($v, $i, $n) { $p = New-Object string[] $n; for ($c = 1; $c -le $n; $c++) { $p[$c - 1] = Norm $v[$i, $c] }; [string]::Join([char]31, $p) }
function Ym([string]$k) { $y = 0; if ($k.Length -ge 5 -and [int]::TryParse($k.Substring(0, 5), [ref]$y)) { $y } else { 0 } }
function NextYm([int]$ym) { $y = [math]::Floor($ym / 100); $m = $ym % 100 + 1; if ($m -gt 12) { $y++; $m = 1 }; [int]($y * 100 + $m) }
function Region([string]$cust) {
  $c = if ($cust.Length) { $cust.Substring(0, 1) } else { '' }
  switch ($c) { { $_ -in '1', '2' } { return '大台北地區' } '3' { return '桃竹苗' } { $_ -in '4', '5' } { return '中部' } { $_ -in '6', '7', '8' } { return '南部' } default { return '其他地區' } }
}
function Simplify([string]$s) { $p = $s.Length; foreach ($ch in '-', '/') { $i = $s.IndexOf($ch); if ($i -ge 0 -and $i -lt $p) { $p = $i } }; $s.Substring(0, $p) }
# 實際日期 → 和原始資料一樣的文字（民國 yyymmdd，例如 1150801）。Excel 開 DBF 時可能變成數字或日期序號
function DateText($x) {
  if ($null -eq $x) { return $null }
  if ($x -is [double]) {
    if ($x -ge 19000101 -and $x -le 21001231) { return ('{0}{1:0000}' -f ([math]::Floor($x / 10000) - 1911), ($x % 10000)) }   # 西元 20260801
    if ($x -gt 20000 -and $x -lt 80000) { $d = [DateTime]::FromOADate($x); return ('{0}{1:00}{2:00}' -f ($d.Year - 1911), $d.Month, $d.Day) }   # Excel 日期
    return $x.ToString('0', $INV)   # 民國 1150801
  }
  $s = ([string]$x).Trim()
  if ($s -eq '') { return $null }
  return $s
}
# ---------- 業務交接表（總表資料夾裡的「業務交接.csv」，只存在使用者電腦上）----------
# 每行：原業務員,新業務員,交接日期,客戶代號（可空白＝那位業務的所有客戶）。# 開頭的行是說明。
# 交接日（含）之後實際出貨／退貨的單用新業務員；之前的保留總表原本的。
$HANDOVER_NAME = '業務交接.csv'
$HANDOVER = @()
function RocDate([string]$s) {   # 1151115、115/11/15、2026/11/15、2026-11-15、20261115 → 1151115；看不懂回傳 0
  $s = $s.Trim()
  if ($s -match '^(\d{2,4})[/\-.年](\d{1,2})[/\-.月](\d{1,2})') { $y = [int]$matches[1]; if ($y -gt 1911) { $y -= 1911 }; return $y * 10000 + [int]$matches[2] * 100 + [int]$matches[3] }
  if ($s -match '^\d{8}$') { $v = [int]$s; if ($v -gt 19000000) { return $v - 19110000 } }
  if ($s -match '^\d{6,7}$') { return [int]$s }
  return 0
}
function Load-Handover([string]$dir) {
  $list = New-Object 'System.Collections.Generic.List[object]'
  $path = Join-Path $dir $HANDOVER_NAME
  if (-not (Test-Path -LiteralPath $path)) { return @{ List = $list; Path = $path; Exists = $false; Bad = @() } }
  $bytes = [IO.File]::ReadAllBytes($path)
  try { $text = (New-Object Text.UTF8Encoding($false, $true)).GetString($bytes) } catch { $text = [Text.Encoding]::GetEncoding(950).GetString($bytes) }   # Excel 存的 CSV 可能是 Big5
  $text = $text.TrimStart([char]0xFEFF)
  $bad = @(); $ln = 0
  foreach ($line in ($text -split "`r?`n")) {
    $ln++
    $t = $line.Trim(); if ($t -eq '' -or $t.StartsWith('#')) { continue }
    $c = @($t -split '[,\t，]' | ForEach-Object { $_.Trim().Trim('"') })
    if ($c.Count -lt 3) { $bad += $ln; continue }
    $d = RocDate $c[2]
    if (-not $d) { if ($ln -gt 1) { $bad += $ln }; continue }   # 第一行通常是表頭
    $list.Add([pscustomobject]@{ Old = (Norm $c[0]); New = (Norm $c[1]); Date = $d; Cust = $(if ($c.Count -ge 4) { $c[3].Trim() } else { '' }) })
  }
  return @{ List = $list; Path = $path; Exists = $true; Bad = $bad }
}
function Fmt-Roc([int]$d) { '{0}/{1:00}/{2:00}' -f [math]::Floor($d / 10000), ([math]::Floor($d / 100) % 100), ($d % 100) }

# 傳給 Excel 的值要是原本的數字／文字，不能包著 PowerShell 的外殼（否則 Excel 會出錯）
function Unwrap($v) { if ($null -eq $v) { $null } else { $v.psobject.BaseObject } }
function Get-R1C1($cell) { try { $cell.Formula2R1C1 } catch { $cell.FormulaR1C1 } }
function Set-R1C1($range, $f) { try { $range.Formula2R1C1 = $f } catch { $range.FormulaR1C1 = $f } }

# ---------- 讀新資料（.DBF 或 Excel 都可以，用 Excel 開啟）----------
function Read-Source($xl, [string]$path, $kind) {
  $leaf = Split-Path $path -Leaf
  Say "讀取 $leaf …"
  $wb = $xl.Workbooks.Open($path, 0, $true)
  try {
    $ws = $wb.Worksheets.Item(1); $n = $kind.NRaw
    $head = Get-Values (Rng $ws 1 1 1 $n)
    $diff = New-Object 'System.Collections.Generic.List[string]'
    for ($c = 1; $c -le $n; $c++) {
      $h = (Txt $head[1, $c]).Trim().ToUpper()
      if ($h -eq $kind.Head[$c - 1]) { continue }
      if ($kind.Must -and $kind.Must -notcontains $kind.Head[$c - 1]) { $diff.Add("第 $c 欄 $($kind.Head[$c - 1]) → $h"); continue }   # 廠商的：不是必要的欄位名稱不同只提醒
      $hint = if ($Vendor) { '進貨是 JMSINC、退回廠商是 JMSIBK' } else { '進貨是 JMSSAL、退貨是 JMSSBK' }
      throw "「$leaf」看起來不是$($kind.Label)資料：第 $c 欄應該是 $($kind.Head[$c - 1])，實際是「$h」。請確認選對檔案（$hint）。"
    }
    if ($diff.Count) { Say "  ※ $leaf 有幾欄的英文名稱和預想的不同（照位置對應，請核對新總表）：$([string]::Join('、', $diff))" }
    # 實際日期 DELIVDATE：通常是緊接著的下一欄（進貨 W、退貨 V）
    $dcol = 0
    $more = Get-Values (Rng $ws 1 ($n + 1) 1 ($n + 5))
    for ($c = 1; $c -le 5; $c++) { if ((Txt $more[1, $c]).Trim().ToUpper() -eq 'DELIVDATE') { $dcol = $n + $c; break } }
    $width = if ($dcol) { $dcol } else { $n }
    $rows = New-Object 'System.Collections.Generic.List[object]'
    $last = Last-Row $ws 1
    if ($last -ge 2) {
      $v = Get-Values (Rng $ws 2 1 $last $width)
      for ($i = 1; $i -le $last - 1; $i++) {
        if ((Key $v[$i, 1]) -eq '') { continue }
        $row = New-Object object[] ($n + 1)   # 最後一格放實際日期
        for ($c = 1; $c -le $n; $c++) { $row[$c - 1] = $v[$i, $c] }
        $row[$n] = if ($dcol) { DateText $v[$i, $dcol] } else { $null }
        $rows.Add($row)
      }
    }
    Say "  $leaf：$($rows.Count) 筆$(if (-not $dcol) { '（沒有 DELIVDATE 欄，不會寫入實際日期）' })"
    return , $rows
  } finally { $wb.Close($false) }
}

# 總表 A1 開始的主表格（原始進貨表是 Excel 表格；原始退貨表是一般範圍）
# 某一欄最後一個有內容的列。不用 End(xlUp)：表格下面有空白列時，它會停在表格最後一列
function Last-Row($ws, [int]$col) { $f = $ws.Columns.Item($col).Find('*', $ws.Cells.Item(1, $col), -4123, 2, 1, 2); if ($f) { $f.Row } else { 1 } }
function Get-MainTable($ws) { foreach ($lo in $ws.ListObjects) { if ($lo.Range.Row -eq 1 -and $lo.Range.Column -eq 1) { return $lo } }; $null }

# 原始資料右邊的公式欄（例如進貨 W～AE、退貨 V～AB）：表頭有字、第 2 列是公式
function Get-FormulaCols($ws, $n, [int]$from = 0) {
  $out = New-Object 'System.Collections.Generic.List[object]'
  if (-not $from) { $from = $n + 1 }
  for ($c = $from; $c -le $n + 41; $c++) {
    if ((Txt $ws.Cells.Item(1, $c).Value2) -eq '') { break }
    $cell = $ws.Cells.Item(2, $c)
    if (-not $cell.HasFormula) { break }
    $out.Add([pscustomobject]@{ Col = $c; R1C1 = (Get-R1C1 $cell) })
  }
  return , $out
}

# 廠商總表的打單日期欄：一定在原始資料緊接著的下一欄（進貨 X、退回廠商 Y）。那一欄還不是日期欄時，整欄插入一欄（公式欄、表格跟著右移）。
# $create = $false 時只找、不插
function Get-VendorDateCol($ws, $kind, [bool]$create) {
  $c = $kind.NRaw + 1
  $h = (Txt $ws.Cells.Item(1, $c).Value2).Trim()
  if ($kind.DateAlt -contains $h) { return @{ Col = $c; Msg = '' } }
  if (-not $create) { return @{ Col = 0; Msg = '' } }
  $letter = $ws.Cells.Item(1, $c).Address($false, $false) -replace '\d', ''
  [void]$ws.Columns.Item($c).Insert(-4161)   # xlShiftToRight；在表格裡會變成表格的一欄，右邊的公式會自動調整
  $h1 = New-Object 'object[,]' 1, 1; $h1[0, 0] = [string]$kind.DateHead
  $ws.Cells.Item(1, $c).Value2 = $h1
  $ws.Columns.Item($c).NumberFormat = '@'
  try { $ws.Columns.Item($c).ColumnWidth = 11 } catch {}
  return @{ Col = $c; Msg = "「$($kind.Sheet)」在 $letter 欄插入「$($kind.DateHead)」（JMSINC／JMSIBK 最後一欄 DELIVDATE），原本 $letter 欄以後的欄位往右移一欄" }
}

# 總表裡的實際日期欄：已經有同名表頭就用它；沒有就加在公式欄右邊第一欄（例如進貨 AF、退貨 AC）。
# 那一欄有任何內容就不加（避免蓋掉別的東西）；有主表格時一併把表格加寬，排序時日期才會跟著那一列移動。
function Get-DateCol($ws, $kind, [int]$lastCol, $lo, [bool]$create) {
  $names = if ($kind.DateAlt) { $kind.DateAlt } else { @($kind.DateHead) }
  for ($c = 1; $c -le $lastCol + 10; $c++) { if ($names -contains (Txt $ws.Cells.Item(1, $c).Value2).Trim()) { return @{ Col = $c; Msg = '' } } }
  if (-not $create) { return @{ Col = 0; Msg = '' } }
  $c = $lastCol + 1
  $letter = $ws.Cells.Item(1, $c).Address($false, $false) -replace '\d', ''
  if ($ws.Application.WorksheetFunction.CountA($ws.Columns.Item($c)) -gt 0) {
    return @{ Col = 0; Msg = "「$($kind.Sheet)」的 $letter 欄已經有其他內容，沒有加入「$($kind.DateHead)」欄，這次的實際日期沒有寫進總表。" }
  }
  if ($lo) {
    $loLast = $lo.Range.Column + $lo.Range.Columns.Count - 1
    if ($loLast -ne $c - 1) { return @{ Col = 0; Msg = "表格「$($lo.Name)」沒有剛好到公式欄的最後一欄，沒有加入「$($kind.DateHead)」欄，這次的實際日期沒有寫進總表。" } }
  }
  # 表頭也用「表格（1 格）」寫入：在某些電腦上，先用 Value2 寫入單一文字之後，PowerShell 就無法再用 Value2 寫入整批資料
  $h1 = New-Object 'object[,]' 1, 1; $h1[0, 0] = [string]$kind.DateHead
  $ws.Cells.Item(1, $c).Value2 = $h1
  if ($lo) { [void]$lo.Resize((Rng $ws $lo.Range.Row $lo.Range.Column ($lo.Range.Row + $lo.Range.Rows.Count - 1) $c)) }
  try { $ws.Columns.Item($c).ColumnWidth = 13 } catch {}
  return @{ Col = $c; Msg = "「$($kind.Sheet)」新增 $letter 欄「$($kind.DateHead)」（原始資料最後一欄 DELIVDATE）" }
}

# 每一欄現有資料的型態（數字／文字／是非），新資料照著存，才不會「1」和 1 混在一起
function Get-ColTypes($ws, $last, $n) {
  $from = [math]::Max(2, $last - 300)
  $v = Get-Values (Rng $ws $from 1 $last $n)
  $types = New-Object string[] ($n + 1); $textFmt = New-Object bool[] ($n + 1)
  for ($c = 1; $c -le $n; $c++) {
    $types[$c] = ''
    for ($i = $last - $from + 1; $i -ge 1; $i--) {
      $x = $v[$i, $c]
      if ($null -ne $x) { $types[$c] = if ($x -is [double]) { 'num' } elseif ($x -is [bool]) { 'bool' } else { 'text' }; break }
    }
    $textFmt[$c] = ([string]$ws.Cells.Item($last, $c).NumberFormat) -eq '@'
  }
  return @{ Types = $types; TextFmt = $textFmt }
}
function ToCell($v, [string]$type, [bool]$textFmt) {
  if ($null -eq $v) { return $null }
  if ($v -is [string]) {
    if ($v.Trim() -eq '') { return $null }
    if ($type -eq 'num') { $d = 0.0; if ([double]::TryParse($v.Trim(), [Globalization.NumberStyles]::Float, $INV, [ref]$d)) { return $d } }
    if ($type -eq 'bool') { switch ($v.Trim().ToUpper()) { { $_ -in 'T', 'Y', 'TRUE' } { return $true } { $_ -in 'F', 'N', 'FALSE' } { return $false } } }
    if ($textFmt) { return $v }
    return "'" + $v   # 開頭加 ' 讓 Excel 當成文字存（不會把單號變成數字）
  }
  if ($v -is [double] -and $type -eq 'text') { $s = $v.ToString($INV); if ($textFmt) { return $s } else { return "'" + $s } }
  return $v
}

# ---------- 把一種資料（進貨或退貨）併進總表 ----------
# 一列一列轉成要寫進 Excel 的值
function Row-Array($rows, $ti, $n) {
  $arr = New-Object 'object[,]' $rows.Count, $n
  for ($r = 0; $r -lt $rows.Count; $r++) { $row = $rows[$r]; for ($c = 0; $c -lt $n; $c++) { $arr[$r, $c] = Unwrap (ToCell $row[$c] $ti.Types[$c + 1] $ti.TextFmt[$c + 1]) } }
  return , $arr
}
function Sorted-Sigs($rows, $n) { $s = New-Object string[] $rows.Count; for ($i = 0; $i -lt $rows.Count; $i++) { $s[$i] = SigRow $rows[$i] $n }; [Array]::Sort($s, [StringComparer]::Ordinal); [string]::Join("`n", $s) }

# 廠商總表：第 1 列「廠商代號」「廠商名」剛好在原始資料倒數第 3、第 2 欄的那張工作表（進貨 U、V；退回廠商多一欄 SERIES，是 V、W）
function Find-VendorSheet($wb, $kind) {
  $n = $kind.NRaw
  foreach ($s in $wb.Worksheets) {
    if ((Txt $s.Cells.Item(1, $n - 2).Value2).Trim() -eq '廠商代號' -and (Txt $s.Cells.Item(1, $n - 1).Value2).Trim() -match '^廠商名') { return $s }
  }
  return $null
}

function Merge-Kind($wb, $kind, $src) {
  if ($Vendor) {
    $ws = Find-VendorSheet $wb $kind
    if (-not $ws) { throw "廠商總表裡找不到$($kind.Label)的工作表（第 1 列要有「廠商代號」「廠商名」）。" }
    $kind.Sheet = $ws.Name
  } else {
    $ws = $null; foreach ($s in $wb.Worksheets) { if ($s.Name -eq $kind.Sheet) { $ws = $s } }
    if (-not $ws) { throw "總表裡找不到「$($kind.Sheet)」工作表，請確認選的是總表。" }
    if ((Txt $ws.Cells.Item(1, 1).Value2).Trim() -ne $kind.Key) { throw "「$($kind.Sheet)」的 A1 不是「$($kind.Key)」，請確認選的是總表。" }
  }
  $n = $kind.NRaw
  $vdate = $null
  if ($Vendor) {   # 打單日期欄先插好（要在讀公式欄之前），新資料沒有日期就不插
    $srcHasDate = $false; foreach ($r in $src) { if ($null -ne $r[$n]) { $srcHasDate = $true; break } }
    $vdate = Get-VendorDateCol $ws $kind $srcHasDate
    if ($vdate.Msg) { Say "[$($kind.Label)] $($vdate.Msg)" }
  }
  $rep = if ($null -ne $kind.Rep) { [int]$kind.Rep } else { $n - 1 }   # 業務員是原始資料的最後一欄（進貨 V、退貨 U）；廠商的沒有業務員（-1）
  $oi = [Array]::IndexOf($kind.Head, 'DELIVORD')   # 第幾項（進貨 B 欄、退貨 C 欄）
  $last = Last-Row $ws 1
  if ($last -lt 2) { throw "「$($kind.Sheet)」裡沒有資料，請確認選的是總表。" }
  Say "[$($kind.Label)] 總表目前有 $($last - 1) 筆，檢查重複…"
  $heads = Get-Values (Rng $ws 1 1 1 $n)

  # 新資料依單號分組（同一張單的列保持原本順序）
  $groups = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[object]]'
  foreach ($row in $src) {
    $k = Key $row[0]
    if (-not $groups.ContainsKey($k)) { $groups[$k] = New-Object 'System.Collections.Generic.List[object]' }
    $groups[$k].Add($row)
  }
  # 找出總表裡已經有的單號
  $a = Get-Values (Rng $ws 2 1 $last 1)
  $hits = New-Object 'System.Collections.Generic.List[int]'
  $exMax = ''
  # 這次原始資料涵蓋的期間。在這段期間內、總表有但原始資料沒有的單 = 系統裡已經作廢或刪除
  # 2026-12-02 使用者：系統是依「實際日期」匯出（例如 1150501～1151130），但月底常有單號已經是下個月、實際日期還在上個月的單（客人的轉月日不同），
  # 這種單本來就不在這次的資料裡，不是作廢。所以：總表那一列有實際日期 → 看實際日期在不在這次的日期範圍；沒有實際日期 → 才看單號月份
  $srcMin = 999999; $srcMax = 0; $dMin = 99999999; $dMax = 0
  foreach ($k in $groups.Keys) {
    $y = Ym $k; if ($y) { if ($y -lt $srcMin) { $srcMin = $y }; if ($y -gt $srcMax) { $srcMax = $y } }
    foreach ($row in $groups[$k]) { $d = 0; if ($row[$n] -and [int]::TryParse([string]$row[$n], [ref]$d) -and $d -gt 0) { if ($d -lt $dMin) { $dMin = $d }; if ($d -gt $dMax) { $dMax = $d } } }
  }
  $useDate = $dMax -gt 0
  $exDates = $null
  if ($useDate) {
    $dc0 = if ($Vendor) { [int]$vdate.Col } else { (Get-DateCol $ws $kind ($n + 40) $null $false).Col }
    if ($dc0) { $exDates = Get-Values (Rng $ws 2 $dc0 $last $dc0) }
  }
  $outside = New-Object 'System.Collections.Generic.HashSet[string]'   # 單號在期間內、但實際日期在這次範圍外的單（轉月）：不問
  $missRows = New-Object 'System.Collections.Generic.List[int]'
  $missOrd = New-Object 'System.Collections.Generic.List[string]'
  $missMon = New-Object 'System.Collections.Generic.SortedDictionary[int,int]'
  $prevMiss = ''
  for ($i = 1; $i -le $last - 1; $i++) {
    $k = Key $a[$i, 1]
    if ([string]::CompareOrdinal($k, $exMax) -gt 0) { $exMax = $k }
    if ($groups.ContainsKey($k)) { $hits.Add($i + 1); continue }
    $y = Ym $k
    $d = 0
    if ($null -ne $exDates) { $t = DateText $exDates[$i, 1]; if ($t) { [void][int]::TryParse($t, [ref]$d) } }
    $inRange = if ($d -gt 0) { $d -ge $dMin -and $d -le $dMax } else { $y -ge $srcMin -and $y -le $srcMax }
    if ($k -ne '' -and -not $inRange -and $d -gt 0 -and $y -ge $srcMin -and $y -le $srcMax) { [void]$outside.Add($k) }
    if ($k -ne '' -and $inRange) {
      $missRows.Add($i + 1)
      if ($k -ne $prevMiss) { $missOrd.Add($k); if ($missMon.ContainsKey($y)) { $missMon[$y]++ } else { $missMon[$y] = 1 } }
      $prevMiss = $k
    }
  }
  $a = $null; $exDates = $null
  $fmtD = { param($v) '{0}/{1:00}/{2:00}' -f [math]::Floor($v / 10000), ([math]::Floor($v / 100) % 100), ($v % 100) }
  $outsideNote = if ($outside.Count) { "單號月份在這次期間內、但實際日期在這次資料（$(& $fmtD $dMin)～$(& $fmtD $dMax)）以外的單：$($outside.Count) 張（多半是月底的轉月單），不算作廢、照樣保留。" } else { '' }
  if ($outsideNote) { Say "[$($kind.Label)] $outsideNote" }
  $removeMiss = $false; $missNote = ''
  if ($missRows.Count) {
    $fmtYm = { param($v) '{0}/{1:00}' -f [math]::Floor($v / 100), ($v % 100) }
    $mon = @(); foreach ($e in $missMon.GetEnumerator()) { $mon += ('{0}：{1} 張' -f (& $fmtYm $e.Key), $e.Value) }
    $ex20 = [string]::Join('、', ($missOrd | Select-Object -First 20)) + $(if ($missOrd.Count -gt 20) { '…' } else { '' })
    $range = if ($useDate) { "實際日期 $(& $fmtD $dMin)～$(& $fmtD $dMax)" } else { "單號月份 $(& $fmtYm $srcMin)～$(& $fmtYm $srcMax)" }
    $missNote = "系統裡已經沒有的單（這次原始資料涵蓋 $range，總表有、原始資料沒有，多半是作廢或刪除）：$($missOrd.Count) 張、$($missRows.Count) 筆。月份：$([string]::Join('、', $mon))。單號：$ex20"
    if ($NoUI) { $removeMiss = [bool]$RemoveMissing }
    else {
      $q = "「$($kind.Sheet)」裡有 $($missOrd.Count) 張單（$($missRows.Count) 筆），在這次 $($kind.Label)原始資料的期間（$range）內，但系統裡已經沒有這張單，多半是作廢或刪除了。$(if ($outside.Count) { "`n（另外有 $($outside.Count) 張單號月份在期間內、但實際日期在期間外的轉月單，不在這裡，會照樣保留。）" })`n`n單號：$ex20`n`n要從新的總表刪除這些單嗎？`n（只影響另存的新總表，原本的總表不會被改動。如果這次的原始資料不是完整匯出整段期間，請按「否」。）"
      $removeMiss = (Show-Msg $owner $q 'Question' 'YesNo') -eq 'Yes'
    }
    Say "[$($kind.Label)] 系統裡已經沒有的單：$($missOrd.Count) 張、$($missRows.Count) 筆$(if ($removeMiss) { '，會從新總表刪除' } else { '，保留' })"
  }
  # 讀出這些單號在總表裡的內容（相鄰的列一次讀）
  $exRows = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[int]]'
  $exVals = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[object]]'
  $j = 0
  while ($j -lt $hits.Count) {
    $s = $hits[$j]; $e = $s
    while ($j + 1 -lt $hits.Count -and $hits[$j + 1] - $e -le 50) { $j++; $e = $hits[$j] }
    $j++
    $v = Get-Values (Rng $ws $s 1 $e $n)
    for ($i = 1; $i -le $e - $s + 1; $i++) {
      $k = Key $v[$i, 1]
      if (-not $groups.ContainsKey($k)) { continue }
      if (-not $exRows.ContainsKey($k)) { $exRows[$k] = New-Object 'System.Collections.Generic.List[int]'; $exVals[$k] = New-Object 'System.Collections.Generic.List[object]' }
      $row = New-Object object[] $n; for ($c = 1; $c -le $n; $c++) { $row[$c - 1] = $v[$i, $c] }
      $exRows[$k].Add($s + $i - 1); $exVals[$k].Add($row)
    }
  }
  # 逐張單比對：
  #   總表沒有 → 新增
  #   每一列每一格都一樣 → 重複，跳過
  #   只有業務員不同 → 保留總表原本的
  #   其他欄位不同 → 改用新資料，但業務員保留總表原本的
  $keys = [string[]]@($groups.Keys); [Array]::Sort($keys, [StringComparer]::Ordinal)
  $add = New-Object 'System.Collections.Generic.List[object]'
  $replace = New-Object 'System.Collections.Generic.List[object]'
  $dup = 0; $dupRows = 0; $keptRep = 0; $addOrders = 0
  $repChg = New-Object 'System.Collections.Generic.SortedDictionary[string,int]'   # 「原本 → 系統」的業務員：幾張單
  $repEx = New-Object 'System.Collections.Generic.Dictionary[string,string]'       # 每種改法舉一個單號
  $repSpan = @{}                                                                     # 每種改法：實際日期最早、最晚
  $repHand = New-Object 'System.Collections.Generic.SortedDictionary[string,int]'   # 依業務交接表改成新業務員的：幾張單
  foreach ($k in $keys) {
    $rows = $groups[$k]
    if (-not $exRows.ContainsKey($k)) { foreach ($r in $rows) { $add.Add($r) }; $addOrders++; continue }
    $ex = $exVals[$k]
    # 業務員一律保留總表原本的（系統事後改了業務員，總表仍記當初實際負責的人）：
    #   依第幾項（DELIVORD）找到總表原本那一列的業務員；系統多出來的列，用這張單原本的業務員；總表原本是空白才用系統的
    $orig = @{}; $first = $null
    if ($rep -lt 0) { $ex2 = @() } else { $ex2 = $ex }   # 沒有業務員：不用找原本的業務員
    foreach ($x in $ex2) {
      if ((Norm $x[$rep]) -eq '') { continue }
      if ($null -eq $first) { $first = $x[$rep] }
      if ($oi -ge 0) { $o = Norm $x[$oi]; if (-not $orig.ContainsKey($o)) { $orig[$o] = $x[$rep] } }
    }
    $merged = New-Object 'System.Collections.Generic.List[object]'
    $chgThis = $null; $handThis = $null
    for ($i = 0; $i -lt $rows.Count; $i++) {
      $x = $rows[$i].Clone()
      $o = if ($oi -ge 0) { Norm $x[$oi] } else { '' }
      if ($rep -lt 0) { $merged.Add($x); continue }
      $keep = if ($orig.ContainsKey($o)) { $orig[$o] } elseif ($ex.Count -eq $rows.Count -and (Norm $ex[$i][$rep]) -ne '') { $ex[$i][$rep] } else { $first }
      if ($null -ne $keep) {
        $kNorm = Norm $keep; $sNorm = Norm $x[$rep]
        if ($kNorm -cne $sNorm -and $sNorm -ne '') {
          # 業務交接：交接日（含）之後的單用新業務員。沒有實際日期時看單號月份：交接月份之後的月份才算
          $dd = 0; [void][int]::TryParse([string]$x[$n], [ref]$dd)
          $cust = Norm $x[$kind.Cust - 1]
          $hit = $null
          foreach ($h in $HANDOVER) {
            if ($h.Old -cne $kNorm -or $h.New -cne $sNorm) { continue }
            if ($h.Cust -ne '' -and $h.Cust -cne $cust) { continue }
            if (($dd -and $dd -ge $h.Date) -or (-not $dd -and (Ym $k) -gt [math]::Floor($h.Date / 100))) { $hit = $h; break }
          }
          if ($hit) { if ($null -eq $handThis) { $handThis = "$kNorm → $sNorm（交接日 $(Fmt-Roc $hit.Date)）" }; $merged.Add($x); continue }
          if ($null -eq $chgThis) { $chgThis = "$kNorm → $sNorm" }
          if ($dd) { $span = $repSpan[$chgThis]; if ($null -eq $span) { $repSpan[$chgThis] = @($dd, $dd) } else { if ($dd -lt $span[0]) { $span[0] = $dd }; if ($dd -gt $span[1]) { $span[1] = $dd } } }
        }
        $x[$rep] = $keep
      }
      $merged.Add($x)
    }
    if ($chgThis) { if ($repChg.ContainsKey($chgThis)) { $repChg[$chgThis]++ } else { $repChg[$chgThis] = 1; $repEx[$chgThis] = $k } }
    if ($handThis) { if ($repHand.ContainsKey($handThis)) { $repHand[$handThis]++ } else { $repHand[$handThis] = 1 } }
    $es = Sorted-Sigs $ex $n
    if ((Sorted-Sigs $merged $n) -ceq $es) {
      if ((Sorted-Sigs $rows $n) -ceq $es) { $dup++; $dupRows += $rows.Count } else { $keptRep++ }
      continue
    }
    # 哪些欄位不一樣（筆數相同時比對）。同一張單裡各列的順序可能和系統不同，所以先依 DELIVORD（第幾項）對齊再比，
    # 否則順序一不同，每一欄都會被當成不同
    $cols = New-Object 'System.Collections.Generic.List[string]'
    if ($ex.Count -eq $merged.Count) {
      $pair = $null
      if ($oi -ge 0) {
        $mm = @{}; foreach ($x in $merged) { $mm[(Norm $x[$oi])] = $x }
        if ($mm.Count -eq $merged.Count) {
          $pair = New-Object 'System.Collections.Generic.List[object]'
          foreach ($x in $ex) { $o = Norm $x[$oi]; if ($mm.ContainsKey($o)) { $pair.Add($mm[$o]) } else { $pair = $null; break } }
        }
      }
      if (-not $pair) {   # 對不起來時：兩邊各自依內容排序再比
        $sortRows = { param($rs) , @($rs | Sort-Object { SigRow $_ $n }) }
        $exS = & $sortRows $ex; $pair = & $sortRows $merged
      } else { $exS = $ex }
      for ($c = 0; $c -lt $n; $c++) {
        for ($i = 0; $i -lt $exS.Count; $i++) { if ((Norm $exS[$i][$c]) -cne (Norm $pair[$i][$c])) { $cols.Add((Txt $heads[1, ($c + 1)])); break } }
      }
    }
    $replace.Add([pscustomobject]@{ Key = $k; Rows = $exRows[$k]; New = $merged; ExCount = $ex.Count; Cols = $cols })
  }
  Say "[$($kind.Label)] 新增 $addOrders 張單（$($add.Count) 筆）、重複跳過 $dup 張單、$(if ($rep -ge 0) { "只有業務員不同 $keptRep 張單、" })改用新資料 $($replace.Count) 張單"

  $fcols = if ($vdate -and $vdate.Col) { Get-FormulaCols $ws $n ($vdate.Col + 1) } else { Get-FormulaCols $ws $n }
  $lastCol = if ($fcols.Count) { $fcols[$fcols.Count - 1].Col } else { $n }
  $ti = Get-ColTypes $ws $last $n
  $lo = Get-MainTable $ws
  # 實際日期欄（新資料有日期才新增）
  $hasDates = $false; foreach ($r in $src) { if ($null -ne $r[$n]) { $hasDates = $true; break } }
  $dinfo = if ($Vendor) { $vdate } else { Get-DateCol $ws $kind $lastCol $lo $hasDates }
  $dc = [int]$dinfo.Col; $dateNote = [string]$dinfo.Msg
  $lastAll = [math]::Max($lastCol, $dc)   # 排序、清空時要包含日期欄
  $dateFill = 0; $dateNew = 0
  if ($dc -and $hasDates) {
    # 總表裡已經有的單：補上（或更新成）新資料的實際日期。一次讀、一次寫，資料多也很快
    (Rng $ws 2 $dc $last $dc).NumberFormat = '@'
    $dv = Get-Values (Rng $ws 2 $dc $last $dc)
    foreach ($k in $exRows.Keys) {
      $pos = $exRows[$k]; $nr = $groups[$k]
      for ($i = 0; $i -lt $pos.Count; $i++) {
        $d = if ($nr.Count -eq $pos.Count) { $nr[$i][$n] } else { $nr[0][$n] }
        if ($null -eq $d) { continue }
        if ((Txt $dv[($pos[$i] - 1), 1]) -cne [string]$d) { $dv[($pos[$i] - 1), 1] = [string]$d; $dateFill++ }
      }
    }
    if ($dateFill) {
      Say "[$($kind.Label)] 補上總表裡 $dateFill 筆的實際日期…"
      $darr = New-Object 'object[,]' ($last - 1), 1   # 和其他寫入一樣用 0 起算的陣列
      for ($i = 1; $i -le $last - 1; $i++) { $darr[($i - 1), 0] = Unwrap $dv[$i, 1] }   # Unwrap：見函式說明
      (Rng $ws 2 $dc $last $dc).Value2 = $darr
    }
    $dv = $null
  }
  $changed = New-Object 'System.Collections.Generic.List[object]'   # 這次寫進去的所有列（給對照表用）
  foreach ($r in $add) { $changed.Add($r) }
  $addRows = $add.Count
  # 改用新資料：同一位置直接覆蓋；新資料比較多 → 多的接在後面；比較少 → 多出來的舊列清空（排序後移到最下面再刪掉）
  $cleared = 0
  foreach ($rp in $replace) {
    $m = [math]::Min($rp.Rows.Count, $rp.New.Count)
    for ($i = 0; $i -lt $m; $i++) { $r = $rp.Rows[$i]; (Rng $ws $r 1 $r $n).Value2 = (Row-Array @(, $rp.New[$i]) $ti $n) }
    for ($i = $m; $i -lt $rp.New.Count; $i++) { $add.Add($rp.New[$i]) }
    for ($i = $m; $i -lt $rp.Rows.Count; $i++) { [void](Rng $ws $rp.Rows[$i] 1 $rp.Rows[$i] $n).ClearContents(); if ($dc) { [void]$ws.Cells.Item($rp.Rows[$i], $dc).ClearContents() }; $cleared++ }
    foreach ($r in $rp.New) { $changed.Add($r) }
  }
  $removed = 0
  if ($removeMiss) {
    Say "[$($kind.Label)] 刪除系統裡已經沒有的 $($missOrd.Count) 張單…"
    # 相鄰的列一次清空
    $j = 0
    while ($j -lt $missRows.Count) {
      $s0 = $missRows[$j]; $e0 = $s0
      while ($j + 1 -lt $missRows.Count -and $missRows[$j + 1] -eq $e0 + 1) { $j++; $e0 = $missRows[$j] }
      $j++
      [void](Rng $ws $s0 1 $e0 $n).ClearContents(); if ($dc) { [void](Rng $ws $s0 $dc $e0 $dc).ClearContents() }
      $removed += $e0 - $s0 + 1
    }
    $cleared += $removed
  }
  $start = $last + 1; $end = $last + $add.Count; $sorted = $false
  $newMax = $exMax; $minAdd = $null
  foreach ($r in $add) {
    $k = Key $r[0]
    if ([string]::CompareOrdinal($k, $newMax) -gt 0) { $newMax = $k }
    if ($null -eq $minAdd -or [string]::CompareOrdinal($k, $minAdd) -lt 0) { $minAdd = $k }
  }
  if ($add.Count) {
    if ($lo) {
      $loEnd = $lo.Range.Row + $lo.Range.Rows.Count - 1
      if ($loEnd -lt $end) { [void]$lo.Resize((Rng $ws 1 1 $end $lo.Range.Columns.Count)) }
    }
    for ($c = 1; $c -le $lastCol; $c++) { try { (Rng $ws $start $c $end $c).NumberFormat = $ws.Cells.Item($last, $c).NumberFormat } catch {} }
    Say "[$($kind.Label)] 寫入第 $start ～ $end 列，補上公式…"
    (Rng $ws $start 1 $end $n).Value2 = (Row-Array $add $ti $n)
    foreach ($f in $fcols) { Set-R1C1 (Rng $ws $start $f.Col $end $f.Col) $f.R1C1 }
    if ($dc) {
      $da = New-Object 'object[,]' $add.Count, 1
      for ($r = 0; $r -lt $add.Count; $r++) { $d = $add[$r][$n]; if ($null -ne $d) { $da[$r, 0] = Unwrap ([string]$d); $dateNew++ } }
      (Rng $ws $start $dc $end $dc).NumberFormat = '@'
      (Rng $ws $start $dc $end $dc).Value2 = $da
    }
  }
  # 有比目前最後一張還早的單號（例如補來的 3 月退貨），或有清空的列 → 整張表依單號重新排序
  if ($cleared -or ($add.Count -and [string]::CompareOrdinal($minAdd, $exMax) -le 0)) {
    Say "[$($kind.Label)] 整張表依單號重新排序…"
    $sortEnd = [math]::Max($last, $end)
    if ($lo) {
      $st = $lo.Sort; $st.SortFields.Clear(); [void]$st.SortFields.Add($lo.ListColumns.Item(1).DataBodyRange, 0, 1); $st.Header = 1; $st.MatchCase = $false; [void]$st.Apply()
    } else {
      $st = $ws.Sort; $st.SortFields.Clear(); [void]$st.SortFields.Add((Rng $ws 2 1 $sortEnd 1), 0, 1); $st.SetRange((Rng $ws 1 1 $sortEnd $lastAll)); $st.Header = 1; $st.MatchCase = $false; [void]$st.Apply()
    }
    $sorted = $true
  }
  $newLast = Last-Row $ws 1
  # 資料下面的空白列（表格多出來的列、AE 一路到底的公式、清空的舊列）全部清掉，檔案會變小、開起來比較快
  $trim = ''
  $tail = [math]::Max([math]::Max($last, $end), (Last-Row $ws $lastCol))
  if ($lo) {
    $loEnd = $lo.Range.Row + $lo.Range.Rows.Count - 1
    $tail = [math]::Max($tail, $loEnd)
    if ($loEnd -gt $newLast) { [void]$lo.Resize((Rng $ws 1 1 $newLast $lo.Range.Columns.Count)) }
  }
  if ($tail -gt $newLast) {
    Say "[$($kind.Label)] 清掉資料下面第 $($newLast + 1) ～ $tail 列的空白列…"
    [void](Rng $ws ($newLast + 1) 1 $tail $lastAll).Clear()
    $trim = "「$($kind.Sheet)」資料只到第 $newLast 列，下面第 $($newLast + 1) ～ $tail 列的空白列和公式已清掉" + $(if ($lo) { "（表格「$($lo.Name)」縮到第 $newLast 列）" } else { '' })
  }
  # 實際日期：還有幾筆沒有
  $dateBlank = 0; $dateLetter = ''
  if ($dc) {
    $dateBlank = ($newLast - 1) - [int]$ws.Application.WorksheetFunction.CountA((Rng $ws 2 $dc $newLast $dc))
    $dateLetter = $ws.Cells.Item(1, $dc).Address($false, $false) -replace '\d', ''
  }
  # 還沒有日期的單，分成兩種原因寫進報告：0 = 這次的原始資料裡找不到這張單；1 = 原始資料有這張單，但 DELIVDATE 本身是空的
  $dateWhy = New-Object 'System.Collections.Generic.List[string]'
  if ($dc -and $dateBlank -gt 0) {
    $ka = Get-Values (Rng $ws 2 1 $newLast 1); $kd = Get-Values (Rng $ws 2 $dc $newLast $dc)
    $cnt = @(0, 0)
    $months = @((New-Object 'System.Collections.Generic.SortedDictionary[int,int]'), (New-Object 'System.Collections.Generic.SortedDictionary[int,int]'))
    $samples = @((New-Object 'System.Collections.Generic.List[string]'), (New-Object 'System.Collections.Generic.List[string]'))
    $lastYm = @(-1, -1)   # 每個月份舉一個例子
    for ($i = 1; $i -le $newLast - 1; $i++) {
      if ((Txt $kd[$i, 1]).Trim() -ne '') { continue }
      $k = Key $ka[$i, 1]; if ($k -eq '') { continue }
      $t = if ($groups.ContainsKey($k)) { 1 } else { 0 }
      $cnt[$t]++
      $ym = Ym $k; if ($months[$t].ContainsKey($ym)) { $months[$t][$ym]++ } else { $months[$t][$ym] = 1 }
      if ($ym -ne $lastYm[$t] -and $samples[$t].Count -lt 12) { $samples[$t].Add("$k（第 $($i + 1) 列）"); $lastYm[$t] = $ym }
    }
    $why = @("這次的 $($SRCN -join '／') 裡找不到這張單（可能是原始資料沒有涵蓋那段期間，或單已作廢／單號不同）", '原始資料有這張單，但 DELIVDATE 本身是空的')
    for ($t = 0; $t -lt 2; $t++) {
      if (-not $cnt[$t]) { continue }
      $ms = @(); foreach ($e in $months[$t].GetEnumerator()) { $ms += ('{0}：{1} 筆' -f $(if ($e.Key) { '{0}/{1:00}' -f [math]::Floor($e.Key / 100), ($e.Key % 100) } else { '看不出月份' }), $e.Value) }
      $mtxt = if ($ms.Count -gt 12) { [string]::Join('、', $ms[0..11]) + "…等 $($ms.Count) 個月" } else { [string]::Join('、', $ms) }
      $dateWhy.Add("$($why[$t])：$($cnt[$t]) 筆。月份：$mtxt")
      $dateWhy.Add('      每個月的例子：' + [string]::Join('、', $samples[$t]))
    }
    $ka = $null; $kd = $null
  }
  return [pscustomobject]@{
    Kind = $kind; Ws = $ws; Before = $last - 1; After = $newLast - 1; NewLast = $newLast; Sorted = $sorted; Trim = $trim
    MissNote = $missNote; OutsideNote = $outsideNote; Removed = $removed; RemovedOrders = $(if ($removed) { $missOrd.Count } else { 0 })
    DateCol = $dc; DateLetter = $dateLetter; DateFill = $dateFill; DateNew = $dateNew; DateBlank = $dateBlank; DateNote = $dateNote; DateWhy = $dateWhy
    RepChg = $repChg; RepEx = $repEx; RepSpan = $repSpan; RepHand = $repHand
    AddOrders = $addOrders; AddRows = $addRows; Dup = $dup; DupRows = $dupRows; KeptRep = $keptRep; Replace = $replace
    Changed = $changed; FCols = $fcols; MaxYm = (Ym $newMax)
  }
}

# ---------- 第 1 列的 UNIQUE 清單（AK、AT、BM…）：表頭 → 清單內容 ----------
function Get-Spills($ws) {
  $map = New-Object 'System.Collections.Generic.Dictionary[string,object]'
  $maxCol = $ws.UsedRange.Column + $ws.UsedRange.Columns.Count - 1
  for ($c = 1; $c -le $maxCol; $c++) {
    $cell = $ws.Cells.Item(1, $c)
    if (-not $cell.HasFormula -or (Get-R1C1 $cell) -notmatch 'UNIQUE\(' -or -not $cell.HasSpill) { continue }
    $h = (Txt $cell.Value2).Trim()
    if ($map.ContainsKey($h)) { continue }
    $sp = $cell.SpillingToRange; $v = Get-Values $sp
    $vals = New-Object 'System.Collections.Generic.List[object]'
    for ($i = 2; $i -le $v.GetLength(0); $i++) {   # 第 1 格是表頭
      $x = $v[$i, 1]
      if ($null -eq $x -or $x -is [int]) { continue }   # 錯誤值不要；最後的空白（顯示成 0）照樣保留，和清單完全一樣
      $vals.Add($x)
    }
    $map[$h] = [pscustomobject]@{ Col = ($cell.Address($false, $false) -replace '\d', ''); Vals = $vals }
  }
  return , $map
}

# ---------- BB～BJ 對照表（給 Power Pivot 用）----------
# 和 AK、AT、BM 同名的（代號+客戶、商品代號、商品代碼(簡化)）：整張改成和那個 UNIQUE 清單一模一樣
# 其他（年份、年月、月份、區域、顏色、類別）：把「進貨」新出現的值加到最下面
function Update-Dims($ws, $results) {
  $derive = @{
    '代號+客戶' = { param($r, $k) (Txt $r[$k.Cust - 1]) + (Txt $r[$k.Name - 1]) }
    '商品代號' = { param($r, $k) Txt $r[$k.Sku - 1] }
    '訂單年份' = { param($r, $k) $o = Key $r[0]; if ($o.Length -ge 3) { $o.Substring(0, 3) } else { '' } }
    '訂單年月' = { param($r, $k) $o = Key $r[0]; if ($o.Length -ge 5) { $o.Substring(0, 5) } else { '' } }
    '訂單月份' = { param($r, $k) $o = Key $r[0]; if ($o.Length -ge 5) { $o.Substring(3, 2) } else { '' } }
    '區域' = { param($r, $k) Region (Txt $r[$k.Cust - 1]) }
    '顏色代號' = { param($r, $k) Txt $r[$k.Color - 1] }
    '商品代碼(簡化)' = { param($r, $k) Simplify (Txt $r[$k.Sku - 1]) }
    '商品類別' = { param($r, $k) Txt $r[$k.Cat - 1] }
  }
  $spills = Get-Spills $ws
  $log = New-Object 'System.Collections.Generic.List[string]'
  foreach ($lo in @($ws.ListObjects)) {
    if ($lo.Range.Column -eq 1 -or $lo.Range.Columns.Count -ne 1) { continue }
    $h = (Txt $lo.Range.Cells.Item(1, 1).Value2).Trim()
    if (-not $derive.ContainsKey($h)) { continue }
    $top = $lo.Range.Row; $col = $lo.Range.Column; $oldEnd = $top + $lo.Range.Rows.Count - 1
    $old = New-Object 'System.Collections.Generic.List[object]'
    $isNum = $false; $found = $false
    if ($lo.DataBodyRange) {
      $v = Get-Values $lo.DataBodyRange
      for ($i = 1; $i -le $v.GetLength(0); $i++) {
        $x = $v[$i, 1]; $old.Add($x)
        if ($null -ne $x -and -not $found) { $isNum = $x -is [double]; $found = $true }
      }
    }
    if ($spills.ContainsKey($h)) {
      $want = $spills[$h].Vals
      if (-not $want.Count) { continue }
      $same = $want.Count -eq $old.Count
      if ($same) { for ($i = 0; $i -lt $want.Count; $i++) { if ((Txt $want[$i]) -cne (Txt $old[$i])) { $same = $false; break } } }
      if ($same) { continue }
      $vals = $want; $newEnd = $top + $want.Count; $what = "整張改成和 $($spills[$h].Col) 欄的清單一樣：原本 $($old.Count) 個 → 現在 $($want.Count) 個"
    } else {
      $seen = New-Object 'System.Collections.Generic.HashSet[string]'
      foreach ($x in $old) { if ($null -ne $x) { [void]$seen.Add((Txt $x).Trim()) } }
      $new = New-Object 'System.Collections.Generic.List[object]'
      foreach ($res in $results) {
        if ($res.Kind.Label -ne '進貨') { continue }   # 對照表是從進貨資料算出來的
        foreach ($r in $res.Changed) {
          $val = ([string](& $derive[$h] $r $res.Kind)).Trim()
          if ($val -ne '' -and $seen.Add($val)) { $new.Add($val) }
        }
      }
      if (-not $new.Count) { continue }
      $vals = New-Object 'System.Collections.Generic.List[object]'; foreach ($x in $old) { $vals.Add($x) }; foreach ($x in $new) { $vals.Add($x) }
      $newEnd = $top + $vals.Count; $what = "加入 $($new.Count) 個：$([string]::Join('、', ($new | Select-Object -First 20)))$(if ($new.Count -gt 20) { '…' })"
    }
    if ($newEnd -gt $oldEnd -and $ws.Application.WorksheetFunction.CountA((Rng $ws ($oldEnd + 1) $col $newEnd $col)) -gt 0) {
      $log.Add("對照表「$h」下方的格子有其他內容，沒有自動更新，請自己確認。"); continue
    }
    $textFmt = ([string]$ws.Cells.Item($top + 1, $col).NumberFormat) -eq '@'
    $arr = New-Object 'object[,]' $vals.Count, 1
    for ($i = 0; $i -lt $vals.Count; $i++) {
      $x = $vals[$i]; $d = 0.0
      $arr[$i, 0] = Unwrap $(if ($null -eq $x) { $null }
        elseif ($isNum -and [double]::TryParse((Txt $x), [Globalization.NumberStyles]::Float, $INV, [ref]$d)) { $d }
        elseif ($x -is [double]) { $x }
        elseif ($textFmt) { [string]$x } else { "'" + [string]$x })
    }
    [void]$lo.Resize((Rng $ws $top $col $newEnd $col))
    (Rng $ws ($top + 1) $col $newEnd $col).Value2 = $arr
    if ($oldEnd -gt $newEnd) { [void](Rng $ws ($newEnd + 1) $col $oldEnd $col).Clear() }
    $log.Add("對照表「$h」$what")
  }
  return , $log
}

# ---------- AK、AT、BM 這類 UNIQUE 清單變長時，右邊的公式（AL～AP 等）跟著往下補 ----------
function Extend-SpillFormulas($ws) {
  $log = New-Object 'System.Collections.Generic.List[string]'
  $maxCol = $ws.UsedRange.Column + $ws.UsedRange.Columns.Count - 1
  for ($c = 1; $c -le $maxCol; $c++) {
    $cell = $ws.Cells.Item(1, $c)
    if (-not $cell.HasFormula) { continue }
    if ((Get-R1C1 $cell) -notmatch 'UNIQUE\(') { continue }
    [void]$cell.Calculate()
    if (-not $cell.HasSpill) { continue }
    $sp = $cell.SpillingToRange
    $spEnd = $sp.Row + $sp.Rows.Count - 1
    $d = $c + 1
    while ($ws.Cells.Item(2, $d).HasFormula) {
      $cur = Last-Row $ws $d
      if ($spEnd -gt $cur) {
        Set-R1C1 (Rng $ws ($cur + 1) $d $spEnd $d) (Get-R1C1 $ws.Cells.Item(2, $d))
        $log.Add("$($ws.Cells.Item(1, $d).Address($false, $false) -replace '\d', '') 欄公式補到第 $spEnd 列（「$((Txt $cell.Value2))」清單變長）")
      }
      $d++
    }
  }
  return , $log
}

function Pick-Open($owner, [string]$title, [string]$filter, [string]$dir) {
  $d = New-Object System.Windows.Forms.OpenFileDialog
  $d.Title = $title; $d.Filter = $filter; if ($dir) { $d.InitialDirectory = $dir }
  if ($d.ShowDialog($owner) -eq 'OK') { $d.FileName } else { '' }
}
function Show-Msg($owner, [string]$text, [string]$icon = 'Information', [string]$buttons = 'OK') {
  [System.Windows.Forms.MessageBox]::Show($owner, $text, '總表更新工具', $buttons, $icon)
}

# ---------- 自動找檔案：記住上次的資料夾，挑出最新的總表、JMSSAL、JMSSBK ----------
$SETTINGS = Join-Path $env:LOCALAPPDATA "$TOOLNAME\settings.json"   # 只記資料夾位置，不記任何資料（廠商總表另外記）
function Load-Folder { try { $f = (Get-Content -LiteralPath $SETTINGS -Raw -Encoding UTF8 | ConvertFrom-Json).Folder; if ($f -and (Test-Path -LiteralPath $f)) { $f } } catch {} }
function Save-Folder([string]$f) { try { New-Item -ItemType Directory -Force (Split-Path $SETTINGS) | Out-Null; (@{ Folder = $f } | ConvertTo-Json) | Set-Content -LiteralPath $SETTINGS -Encoding UTF8 } catch {} }
# 最新的總表：檔名日期最新的優先；同一天的，檔名剛好是「總表_日期」的優先（不要挑到 cd、測試版這類副本）；再比修改時間
function Find-Master([string]$dir) {
  # 廠商總表檔名要有「廠商」；客戶的總表不能有「廠商」（兩種放在同一個資料夾也不會挑錯）
  Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.Name -match '總表' -and ($_.Name -match '廠商') -eq [bool]$Vendor -and $_.Extension -match '^\.xls[xm]$' -and $_.Name -notlike '~$*' } |
    Sort-Object @{ e = { if ($_.BaseName -match '\d{4}-\d{2}-\d{2}') { $matches[0] } else { '' } }; Descending = $true },
                @{ e = { $_.BaseName -match '總表[_ ]\d{4}-\d{2}-\d{2}$' }; Descending = $true },
                @{ e = 'LastWriteTime'; Descending = $true } | Select-Object -First 1
}
# 最新的 JMSSAL／JMSSBK（.DBF 或另存的 Excel，挑修改時間最新的）
function Find-Source([string]$dir, [string]$name) {
  Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.BaseName -ieq $name -and $_.Extension -match '^\.(dbf|xlsx|xls)$' } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
}

# 確認視窗：列出要用的三個檔案，可以更換或不使用。$shot：測試用，存成圖片後自動關閉
function Confirm-Files($state, [string]$shot) {
  $f = New-Object System.Windows.Forms.Form
  $f.Text = $TOOLNAME; $f.StartPosition = 'CenterScreen'; $f.TopMost = $true
  $f.Font = New-Object System.Drawing.Font('Microsoft JhengHei UI', 10)
  $f.FormBorderStyle = 'FixedDialog'; $f.MaximizeBox = $false; $f.MinimizeBox = $false
  $f.ClientSize = New-Object System.Drawing.Size(740, 330)
  $head = New-Object System.Windows.Forms.Label; $head.SetBounds(18, 14, 705, 48)
  $f.Controls.Add($head)
  $vals = @{}
  $rows = if ($Vendor) { @(@('master', '廠商總表'), @('sales', '進貨 JMSINC'), @('returns', '退回 JMSIBK')) } else { @(@('master', '總表'), @('sales', '進貨 JMSSAL'), @('returns', '退貨 JMSSBK')) }
  $y = 74
  foreach ($r in $rows) {
    $k = $r[0]
    $cap = New-Object System.Windows.Forms.Label; $cap.SetBounds(18, $y + 4, 120, 24); $cap.Text = $r[1]; $cap.Font = New-Object System.Drawing.Font('Microsoft JhengHei UI', 10, [System.Drawing.FontStyle]::Bold)
    $val = New-Object System.Windows.Forms.Label; $val.SetBounds(140, $y + 4, 430, 50); $vals[$k] = $val
    $chg = New-Object System.Windows.Forms.Button; $chg.SetBounds(578, $y, 72, 32); $chg.Text = '更換…'; $chg.Tag = $k
    $f.Controls.AddRange(@($cap, $val, $chg))
    if ($k -ne 'master') { $no = New-Object System.Windows.Forms.Button; $no.SetBounds(656, $y, 72, 32); $no.Text = '不使用'; $no.Tag = $k; $f.Controls.Add($no) }
    $y += 64
  }
  $ok = New-Object System.Windows.Forms.Button; $ok.SetBounds(498, 278, 120, 38); $ok.Text = '開始更新'; $ok.DialogResult = 'OK'
  $cancel = New-Object System.Windows.Forms.Button; $cancel.SetBounds(628, 278, 100, 38); $cancel.Text = '取消'; $cancel.DialogResult = 'Cancel'
  $f.Controls.AddRange(@($ok, $cancel)); $f.AcceptButton = $ok; $f.CancelButton = $cancel
  $refresh = {
    $head.Text = "已經自動找出資料夾裡最新的檔案，請確認。不對的話按「更換」。`n資料夾：$($state.Dir)"
    $mt = if ($state.master) { (Get-Item -LiteralPath $state.master).LastWriteTime } else { $null }
    foreach ($k in 'master', 'sales', 'returns') {
      $p = $state[$k]
      if (-not $p) { $vals[$k].Text = $(if ($k -eq 'master') { "（沒有找到，請按「更換」選擇$MASTERWORD）" } else { '（這次不使用）' }); $vals[$k].ForeColor = [System.Drawing.Color]::Gray; continue }
      $fi = Get-Item -LiteralPath $p
      $note = if ($k -ne 'master' -and $mt -and $fi.LastWriteTime -lt $mt) { "　※ 比$MASTERWORD還舊，可能已經加過了（加過的會自動跳過）" } else { '' }
      $vals[$k].Text = "$($fi.Name)`n修改時間 $($fi.LastWriteTime.ToString('yyyy/MM/dd HH:mm'))$note"
      $vals[$k].ForeColor = $(if ($note) { [System.Drawing.Color]::DarkOrange } else { [System.Drawing.SystemColors]::ControlText })
    }
    $ok.Enabled = [bool]$state.master -and ([bool]$state.sales -or [bool]$state.returns)
  }.GetNewClosure()
  # 按鈕：更換、不使用
  foreach ($c in @($f.Controls)) {
    if ($c -isnot [System.Windows.Forms.Button] -or -not $c.Tag) { continue }
    $k = [string]$c.Tag
    if ($c.Text -eq '不使用') { $c.Add_Click({ $state[$k] = $null; & $refresh }.GetNewClosure()); continue }
    $filter = if ($k -eq 'master') { 'Excel 檔案|*.xlsx;*.xlsm' } else { '原始資料|*.dbf;*.xlsx;*.xls|所有檔案|*.*' }
    $c.Add_Click({
        $d = New-Object System.Windows.Forms.OpenFileDialog; $d.Filter = $filter; $d.InitialDirectory = $state.Dir
        if ($d.ShowDialog($f) -eq 'OK') { $state[$k] = $d.FileName; if ($k -eq 'master') { $state.Dir = Split-Path $d.FileName } ; & $refresh }
      }.GetNewClosure())
  }
  & $refresh
  if ($shot) {
    $f.Add_Shown({ $bmp = New-Object System.Drawing.Bitmap($f.Width, $f.Height); $f.DrawToBitmap($bmp, (New-Object System.Drawing.Rectangle(0, 0, $f.Width, $f.Height))); $bmp.Save($shot); $f.DialogResult = 'Cancel' }.GetNewClosure())
  }
  return ($f.ShowDialog() -eq 'OK')
}

# =====================================================================
$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }
$xl = $null; $wb = $null; $exit = 0
try {
  if ($Vendor) {
  Write-Host '================ 廠商總表更新工具 ================'
  Write-Host '把 JMSINC（廠商進貨）、JMSIBK（退回廠商）的新資料接到廠商總表下方：'
  Write-Host '・整張單號的每一列、每一格都一樣 → 視為重複，跳過；單號已經有、但內容不一樣 → 改用新資料'
  Write-Host '・公式自動往下補；最後一欄的實際日期（DELIVDATE）寫進「實際打單日期」欄'
  Write-Host '・進貨和退回廠商放在不同檔案也可以：廠商總表裡沒有的那一種會自動跳過'
  Write-Host '・原本的廠商總表不會被修改，最後會另存成新檔'
  Write-Host ''
  } else {
  Write-Host '================ 總表更新工具 ================'
  Write-Host '把 JMSSAL（進貨）、JMSSBK（退貨）的新資料接到總表下方：'
  Write-Host '・整張單號的每一列、每一格都一樣 → 視為重複，跳過'
  Write-Host '・單號已經有、但內容不一樣 → 改用新資料，業務員保留總表原本的（只有業務員不同就不動）'
  Write-Host '・BB、BC、BI 對照表改成和 AK、AT、BM 的清單一樣；資料下面的空白列會清掉'
  Write-Host '・公式自動往下補，AR2 自動填成最新資料的下一個月'
  Write-Host '・最後一欄的實際日期（DELIVDATE）寫進「實際出貨日期」「實際退貨日期」欄；總表裡已經有的單也會補上日期'
  Write-Host '・原本的總表不會被修改，最後會另存成新檔'
  Write-Host ''
  }
  $SRCN = if ($Vendor) { @('JMSINC', 'JMSIBK') } else { @('JMSSAL', 'JMSSBK') }
  if ($FindIn) {
    # 測試用：只列出會自動選到的檔案（加 -SmokeShot 會把確認視窗存成圖片）
    $state = @{ Dir = $FindIn; master = (Find-Master $FindIn).FullName; sales = (Find-Source $FindIn $SRCN[0]).FullName; returns = (Find-Source $FindIn $SRCN[1]).FullName }
    Write-Output ('FOUND master=' + (Split-Path -Leaf "$($state.master)") + ' sales=' + (Split-Path -Leaf "$($state.sales)") + ' returns=' + (Split-Path -Leaf "$($state.returns)"))
    if ($SmokeShot) { [void](Confirm-Files $state $SmokeShot) }
    return
  }
  if (-not $NoUI) {
    # 第一次用：選一次總表，之後記住它所在的資料夾
    $dir = Load-Folder; $first = $null
    if (-not $dir) {
      $first = Pick-Open $owner "選擇$MASTERWORD Excel（之後會記住這個資料夾，自動找最新的檔案）" 'Excel 檔案|*.xlsx;*.xlsm' ([Environment]::GetFolderPath('Desktop'))
      if (-not $first) { Say "沒有選$MASTERWORD，結束。"; return }
      $dir = Split-Path $first
    }
    $state = @{ Dir = $dir; master = $(if ($first) { $first } else { (Find-Master $dir).FullName }); sales = (Find-Source $dir $SRCN[0]).FullName; returns = (Find-Source $dir $SRCN[1]).FullName }
    if (-not (Confirm-Files $state)) { Say '取消，結束。'; return }
    $Master = $state.master; $Sales = $state.sales; $Returns = $state.returns
    Save-Folder (Split-Path $Master)
  }
  if (-not $Sales -and -not $Returns) { Say '沒有選任何新資料，結束。'; return }
  foreach ($p in @($Master, $Sales, $Returns)) { if ($p -and -not (Test-Path -LiteralPath $p)) { throw "找不到檔案：$p" } }
  $Master = (Resolve-Path -LiteralPath $Master).Path
  Say "$($MASTERWORD)：$Master"

  $xl = New-Object -ComObject Excel.Application
  $xl.DisplayAlerts = $false; $xl.AskToUpdateLinks = $false
  $xl.Visible = -not $NoUI   # 總表有密碼時，讓 Excel 自己跳出輸入密碼的視窗
  $src = [ordered]@{}
  if ($Sales) { $src.sales = Read-Source $xl (Resolve-Path -LiteralPath $Sales).Path $KINDS.sales }
  if ($Returns) { $src.returns = Read-Source $xl (Resolve-Path -LiteralPath $Returns).Path $KINDS.returns }

  $ho = if ($Vendor) { @{ Exists = $false; List = @(); Bad = @() } } else { Load-Handover (Split-Path $Master) }
  $HANDOVER = $ho.List
  if ($ho.Exists) { Say "業務交接表：$($HANDOVER.Count) 筆（$($ho.Path)）$(if ($ho.Bad.Count) { "；第 $([string]::Join('、', $ho.Bad)) 行看不懂，已略過" })" }
  Say "開啟$MASTERWORD（檔案很大時要等 1～2 分鐘）…"
  try {
    $wb = if ($MasterPassword) { $xl.Workbooks.Open($Master, 0, $true, [Type]::Missing, $MasterPassword) } else { $xl.Workbooks.Open($Master, 0, $true) }
  } catch { throw "總表沒有打開（密碼不對或按了取消？）：$($_.Exception.Message)" }
  $xl.Visible = $false
  $origCalc = $xl.Calculation
  $xl.Calculation = $xlManual; $xl.ScreenUpdating = $false; $xl.EnableEvents = $false

  $results = New-Object 'System.Collections.Generic.List[object]'
  $extra = New-Object 'System.Collections.Generic.List[string]'
  $srcPath = @{ sales = $Sales; returns = $Returns }
  foreach ($k in $src.Keys) {
    # 廠商的：進貨和退回廠商可以在不同的檔案，這份總表裡沒有那一種的工作表就跳過
    if ($Vendor -and -not (Find-VendorSheet $wb $KINDS[$k])) {
      $x = "這份廠商總表裡沒有$($KINDS[$k].Label)的工作表（第 1 列有「廠商代號」「廠商名」），$(Split-Path $srcPath[$k] -Leaf) 這次沒有用到。"
      Say $x; $extra.Add($x); continue
    }
    $results.Add((Merge-Kind $wb $KINDS[$k] $src[$k]))
  }
  if ($Vendor -and -not $results.Count) { throw "這份廠商總表裡找不到進貨或退回廠商的工作表（第 1 列要有「廠商代號」「廠商名」）。請確認選對檔案。" }
  $wsSales = $null; foreach ($s in $wb.Worksheets) { if ($s.Name -eq '原始進貨表') { $wsSales = $s } }

  $totalChanged = 0
  foreach ($res in $results) { $totalChanged += $res.Changed.Count; if ($res.Trim) { $extra.Add($res.Trim) } }
  # 先算好有改動的公式欄，UNIQUE 清單才會是最新的
  foreach ($res in $results) {
    if (-not $res.Changed.Count -or -not $res.FCols.Count) { continue }
    $c1 = $res.FCols[0].Col; $c2 = $res.FCols[$res.FCols.Count - 1].Col
    [void](Rng $res.Ws 2 $c1 $res.NewLast $c2).Calculate()
  }
  if (-not $Vendor) {
  Say '補上 AL～AP、AU～AX、BN～BR 等公式…'
  foreach ($x in (Extend-SpillFormulas $wsSales)) { $extra.Add($x) }
  Say '更新 BB～BJ 對照表…'
  foreach ($x in (Update-Dims $wsSales $results)) { $extra.Add($x) }
  # AR2：最新資料的下一個月
  $ymMax = 0; foreach ($res in $results) { if ($res.Kind.Label -eq '進貨' -and $res.MaxYm -gt $ymMax) { $ymMax = $res.MaxYm } }
  if (-not $ymMax) { $ymMax = Ym (Key $wsSales.Cells.Item((Last-Row $wsSales 1), 1).Value2) }
  if ($ymMax) {
    $ar = $wsSales.Range('AR2'); $old = $ar.Value2; $newYm = NextYm $ymMax
    if ($null -eq $old -or ($old -is [double] -and $old -ge 10000 -and $old -lt 100000)) {
      $a1 = New-Object 'object[,]' 1, 1; $a1[0, 0] = [double]$newYm; $ar.Value2 = $a1   # 一樣用 1 格的表格寫入（見 Get-DateCol 的說明）
      $extra.Add("AR2：$(Txt $old) → $newYm（資料到 $ymMax，填下一個月）")
    } else { $extra.Add("AR2 目前是「$(Txt $old)」，看起來不是年月，沒有自動修改，請自己確認。") }
  }
  }

  Say '重新計算公式（資料多時要等幾分鐘）…'
  $xl.Calculate()
  if (-not $NoRefresh) {
    Say '更新樞紐分析和 Power Pivot（資料多時要等幾分鐘）…'
    try { [void]$wb.RefreshAll(); $xl.CalculateUntilAsyncQueriesDone(); $xl.Calculate() }
    catch { $extra.Add("樞紐分析沒有自動更新成功（$($_.Exception.Message)），打開新檔後請按「資料」→「全部重新整理」。") }
  }
  $xl.Calculation = $origCalc

  # ---------- 報告 ----------
  $L = New-Object 'System.Collections.Generic.List[string]'
  $L.Add("$($MASTERWORD)更新報告　$(Get-Date -Format 'yyyy-MM-dd HH:mm')"); $L.Add("$($MASTERWORD)：$Master")
  foreach ($res in $results) {
    $k = $res.Kind
    $kk = if ($k.Label -in '進貨', '廠商進貨') { 'sales' } else { 'returns' }
    $L.Add(''); $L.Add("【$($k.Label)】$(Split-Path $srcPath[$kk] -Leaf)$(if ($Vendor) { "　→ 工作表「$($k.Sheet)」" })")
    $L.Add("  原本 $($res.Before) 筆 → 現在 $($res.After) 筆")
    $L.Add($(if ($Vendor) { '  （「不同的欄位」是同一張單依第幾項 DELIVORD 對齊後比較的結果；進貨總額在系統只記在第一列，其他列是 0，和空白一樣）' } else { '  （「不同的欄位」是同一張單依第幾項 DELIVORD 對齊後比較的結果；退貨總金額／出貨總額在系統只記在第一列，其他列是 0，和空白一樣）' }))
    $L.Add("  新增 $($res.AddOrders) 張單、$($res.AddRows) 筆")
    $L.Add("  重複跳過 $($res.Dup) 張單、$($res.DupRows) 筆")
    if (-not $Vendor) { $L.Add("  只有業務員不同、保留總表原本的：$($res.KeptRep) 張單") }
    if ($res.RepChg.Count) {
      $nChg = 0; foreach ($v in $res.RepChg.Values) { $nChg += $v }
      $L.Add("  系統裡業務員被改過、總表保留原本業務員的：$nChg 張單（原本 → 系統現在）")
      foreach ($e in $res.RepChg.GetEnumerator()) {
        $sp = $res.RepSpan[$e.Key]
        $L.Add("    業務員 $($e.Key)：$($e.Value) 張單$(if ($sp) { "（實際日期 $(Fmt-Roc $sp[0])～$(Fmt-Roc $sp[1])）" })，例如單號 $($res.RepEx[$e.Key])")
      }
      $L.Add("    （如果是業務離職或換手，請在總表資料夾的「$HANDOVER_NAME」填上交接日期，交接日（含）之後的單會改成新業務員，再跑一次）")
    }
    if ($res.RepHand.Count) {
      $nH = 0; foreach ($v in $res.RepHand.Values) { $nH += $v }
      $L.Add("  依業務交接表改成新業務員的：$nH 張單（交接日之前的單仍保留原本的業務員）")
      foreach ($e in $res.RepHand.GetEnumerator()) { $L.Add("    業務員 $($e.Key)：$($e.Value) 張單") }
    }
    $L.Add("  內容不一樣、改用新資料$(if (-not $Vendor) { '（業務員保留原本的）' })：$($res.Replace.Count) 張單")
    foreach ($rp in $res.Replace) {
      $why = if ($rp.Cols.Count) { '不同的欄位：' + [string]::Join('、', $rp.Cols) } else { "筆數不同：總表 $($rp.ExCount) 筆 → 新資料 $($rp.New.Count) 筆" }
      $L.Add("    單號 $($rp.Key)：$why")
    }
    if ($res.Changed.Count) { $L.Add($(if ($res.Sorted) { '  已整張依單號重新排序' } else { '  新資料都接在最後面，原本的順序沒有動' })) }
    if ($res.MissNote) {
      $L.Add('  ' + $res.MissNote)
      $L.Add($(if ($res.Removed) { "    → 已從新總表刪除 $($res.RemovedOrders) 張、$($res.Removed) 筆" } else { '    → 這次保留沒有刪除' }))
    }
    if ($res.OutsideNote) { $L.Add('  ' + $res.OutsideNote) }
    if ($res.DateNote) { $L.Add('  ' + $res.DateNote) }
    if ($res.DateCol) {
      $L.Add("  實際日期（$($res.DateLetter) 欄）：新加入的 $($res.DateNew) 筆有日期、總表原有的單補上 $($res.DateFill) 筆；目前還有 $($res.DateBlank) 筆沒有實際日期")
      if ($res.DateBlank) {
        $L.Add('    沒有日期的原因：')
        foreach ($x in $res.DateWhy) { $L.Add('    ・' + $x.TrimStart()) }
        $L.Add("    （找不到的單：把含有那些月份的 $($SRCN -join '／') 放進資料夾再跑一次就會補上；重複的單會跳過，只補日期。網站遇到沒有日期的單，會改用單號判斷月份）")
      }
    }
  }
  # 業務交接表：有被系統改過的業務員、又還沒有交接表時，建立一份空白範本（只有表頭和說明，沒有任何資料）
  $anyChg = $false; foreach ($res in $results) { if ($res.RepChg.Count) { $anyChg = $true } }
  if ($ho.Exists) {
    $L.Add(''); $L.Add("【業務交接表】$($ho.Path)：$($HANDOVER.Count) 筆")
    foreach ($h in $HANDOVER) { $L.Add("  $($h.Old) → $($h.New)，交接日 $(Fmt-Roc $h.Date)$(if ($h.Cust) { "，只限客戶 $($h.Cust)" } else { '，全部客戶' })") }
    if ($ho.Bad.Count) { $L.Add("  第 $([string]::Join('、', $ho.Bad)) 行看不懂，已略過（格式：原業務員,新業務員,交接日期,客戶代號）") }
  } elseif ($anyChg) {
    $tpl = "原業務員,新業務員,交接日期,客戶代號`r`n# 一行一次交接。交接日（含）之後實際出貨／退貨的單會改成新業務員；之前的保留總表原本的業務員。`r`n# 交接日期可以寫 1151115、115/11/15 或 2026/11/15。客戶代號空白＝那位業務的所有客戶；只交接部分客戶時，一個客戶一行。`r`n# 例如：22,25,1151115,`r`n"
    try { [IO.File]::WriteAllText($ho.Path, $tpl, (New-Object Text.UTF8Encoding($true))); $extra.Add("已在總表資料夾建立空白的「$HANDOVER_NAME」：如果系統改業務員是因為離職或換手，填上交接日期後再跑一次") } catch {}
  }
  if ($extra.Count) { $L.Add(''); $L.Add('【其他】'); foreach ($x in $extra) { $L.Add('  ' + $x) } }
  Write-Host ''; foreach ($x in $L) { Write-Host $x }; Write-Host ''

  # ---------- 另存新檔 ----------
  if (-not $NoUI) {
    $nAdd = 0; $nRep = 0; $nDate = 0; $nDel = 0; foreach ($res in $results) { $nAdd += $res.AddRows; $nRep += $res.Replace.Count; $nDate += $res.DateFill; $nDel += $res.Removed }
    if ($totalChanged) {
      $msg = "新增 $nAdd 筆。" + $(if ($nDel) { "`n刪除系統裡已經沒有的單 $nDel 筆。" } else { '' }) + $(if ($nRep) { "`n有 $nRep 張單號內容不一樣，已改用新資料$(if (-not $Vendor) { '（業務員保留原本的）' })，詳細寫在報告裡。" } else { '' }) + $(if ($nDate) { "`n$MASTERWORD原有的單補上 $nDate 筆實際日期。" } else { '' }) + "`n`n接下來請選擇要存成的新檔名（原本的$MASTERWORD不會被改動）。"
      Show-Msg $owner $msg | Out-Null
    } elseif ($nDate) {
      if ((Show-Msg $owner "沒有新的單，但總表原有的單補上了 $nDate 筆實際出貨／退貨日期。`n`n要另存成新檔嗎？" 'Question' 'YesNo') -ne 'Yes') { Say '沒有存檔（原本的總表沒有改動）。'; return }
    } elseif ($extra.Count -eq 0) {
      Show-Msg $owner '沒有需要新增或修改的資料，總表不用另存。詳細內容請看黑色視窗。' | Out-Null
      return
    } elseif ((Show-Msg $owner "沒有新的資料，但整理了總表（清掉空白列、對照表等，詳見黑色視窗）。`n`n要另存成新檔嗎？" 'Question' 'YesNo') -ne 'Yes') {
      Say '沒有存檔（原本的總表沒有改動）。'; return
    }
    $d = New-Object System.Windows.Forms.SaveFileDialog
    $d.Title = "另存新的$MASTERWORD"; $d.Filter = 'Excel 檔案|*' + [IO.Path]::GetExtension($Master)
    $d.InitialDirectory = Split-Path $Master
    $ext = [IO.Path]::GetExtension($Master)
    # 預設檔名：00_總表_今天日期；同一天跑第二次時（和原本的總表同名）自動加 _2、_3…
    $base = "00_總表_$(Get-Date -Format 'yyyy-MM-dd')"
    if ($Vendor) {   # 廠商總表：沿用原本的檔名，只把日期換成今天（例如「廠商進貨總表 2026-08-31」→「廠商進貨總表 2026-12-02」）
      $bn = [IO.Path]::GetFileNameWithoutExtension($Master)
      $base = if ($bn -match '\d{4}-\d{2}-\d{2}') { $bn -replace '\d{4}-\d{2}-\d{2}', (Get-Date -Format 'yyyy-MM-dd') } else { "$bn $(Get-Date -Format 'yyyy-MM-dd')" }
      $base = $base -replace '_\d+$', ''
    }
    $name = $base + $ext; $i = 2
    while ((Join-Path (Split-Path $Master) $name) -ieq $Master -or (Test-Path -LiteralPath (Join-Path (Split-Path $Master) $name))) { $name = "${base}_$i$ext"; $i++ }
    $d.FileName = $name
    $fmt = if ($ext -match '\.xlsm$') { 52 } else { 51 }
    $xl.ScreenUpdating = $true; $xl.EnableEvents = $true
    # 存檔：選錯檔名或存不進去都讓你重選，不會把做好的更新丟掉
    while ($true) {
      if ($d.ShowDialog($owner) -ne 'OK') {
        if ((Show-Msg $owner "還沒有存檔。`n`n確定不存嗎？選「是」這次的更新就會放棄；選「否」回去選檔名。" 'Warning' 'YesNo') -eq 'Yes') { Say '沒有存檔，這次的更新放棄了（原本的總表沒有改動）。'; return }
        continue
      }
      $Out = [IO.Path]::GetFullPath($d.FileName)
      if ($Out -ieq $Master) {
        Show-Msg $owner "不能和原本的總表用同一個檔名：原本的總表要留著當備份，而且它現在正開著。`n`n請換一個名字（例如 $name）。" 'Warning' | Out-Null
        $d.FileName = $name; continue
      }
      Say "存檔：$Out …"
      try { $wb.SaveAs($Out, $fmt); break }
      catch {
        Say ('存檔失敗：' + $_.Exception.Message)
        Show-Msg $owner ("存不進去：`n" + $_.Exception.Message + "`n`n可能是那個檔案正在 Excel 裡開著，或資料夾不能寫入。做好的更新還在，請換一個檔名或位置再存一次。") 'Warning' | Out-Null
      }
    }
  } else {
    if (-not $Out) { throw '沒有指定要存成的新檔名' }
    $Out = [IO.Path]::GetFullPath($Out)
    if ($Out -ieq $Master) { throw '新檔名不能和原本的總表一樣，請換一個名字（保留原檔當備份）。' }
    Say "存檔：$Out …"
    $fmt = if ($Out -match '\.xlsm$') { 52 } else { 51 }
    $xl.ScreenUpdating = $true; $xl.EnableEvents = $true
    $wb.SaveAs($Out, $fmt)
  }
  $rep = Join-Path (Split-Path $Out) ("$(if ($Vendor) { '廠商' })更新報告_$(Get-Date -Format 'yyyyMMdd_HHmm').txt")
  [IO.File]::WriteAllLines($rep, $L, (New-Object Text.UTF8Encoding($true)))
  Say "完成！報告：$rep"
  if (-not $NoUI) { Show-Msg $owner "完成！`n`n新的$($MASTERWORD)：$Out`n報告：$rep" | Out-Null }
} catch {
  $exit = 1
  Say ('發生錯誤：' + $_.Exception.Message)
  Write-Host ('（給開發者：第 ' + $_.InvocationInfo.ScriptLineNumber + ' 行：' + $_.InvocationInfo.Line.Trim() + '）')
  if (-not $NoUI) { Show-Msg $owner ("發生錯誤，這次的更新沒有存檔（原本的總表沒有改動）：`n`n" + $_.Exception.Message) 'Error' | Out-Null }
} finally {
  if ($wb) { try { $wb.Close($false) } catch {} }
  if ($xl) { try { $xl.Quit() } catch {}; [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($xl) }
  $wb = $null; $xl = $null; $wsSales = $null; $results = $null
  [GC]::Collect(); [GC]::WaitForPendingFinalizers()
}
exit $exit
