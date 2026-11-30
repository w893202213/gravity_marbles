@echo off
REM =====================================================
REM  引力弹珠 · 本地启动脚本（Windows）
REM  双击此文件即可自动启动本地服务器并打开浏览器
REM  依赖：Python 3（Windows Store 或官网安装）
REM =====================================================

chcp 65001 >nul
setlocal

cd /d "%~dp0"

REM 找一个空闲端口（从 8765 开始）
set PORT=8765
:check_port
powershell -Command "if (Test-NetConnection -ComputerName localhost -Port %PORT% -InformationLevel Quiet 2>$null) { exit 1 } else { exit 0 }" >nul 2>&1
if errorlevel 1 (
  set /a PORT+=1
  goto check_port
)

echo.
echo ==========================================
echo   引力弹珠 · Gravity Marbles
echo ==========================================
echo.
echo   启动本地服务器...
echo   URL: http://localhost:%PORT%/
echo.

REM 检测 Python
where python >nul 2>&1
if %errorlevel%==0 (
  set PY=python
  goto found_py
)
where py >nul 2>&1
if %errorlevel%==0 (
  set PY=py
  goto found_py
)

echo ❌ 未检测到 Python，请先安装 Python 3
echo    下载: https://www.python.org/downloads/windows/
echo    安装时务必勾选 "Add Python to PATH"
echo.
pause
exit /b 1

:found_py
echo ✅ 使用 Python: %PY%

REM 后台启动 server（用 start /b 避免新窗口）
start "Gravity Marbles Server" /b cmd /c "%PY% -m http.server %PORT%"

REM 等 server 起来
timeout /t 2 /nobreak >nul

REM 自动打开浏览器
set URL=http://localhost:%PORT%/index.html
start "" "%URL%"

echo ✅ 浏览器已打开
echo.
echo 游戏过程中请勿关闭此窗口。
echo 关闭游戏：关闭此命令行窗口即可。
echo.
echo ==========================================
echo  服务器运行中 · PID 文件写入后可安全关闭
echo ==========================================
echo.

REM 把 server PID 写到临时文件，方便关闭脚本
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":%PORT%" ^| findstr LISTENING') do (
  echo %%a > "%TEMP%\gravity-marbles.pid"
)

pause
endlocal
