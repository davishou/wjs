@echo off
rem Double-click to run. Uses Excel to merge JMSINC / JMSIBK into the vendor master workbook.
powershell -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0update-master.ps1" -Vendor
pause
