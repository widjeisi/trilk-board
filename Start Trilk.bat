@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 LTS x64 from https://nodejs.org/ and reopen this file.
  goto :failed
)
node.exe -e "process.exit(Number(process.arch !== 'x64' || Number(process.versions.node.split('.')[0]) < 24))"
if errorlevel 1 (
  echo Please install Node.js 24 LTS x64 with npm, then reopen this file.
  goto :failed
)
node.exe scripts\launch-local.mjs
if errorlevel 1 goto :failed
popd
exit /b 0

:failed
popd
if not defined CI pause
exit /b 1
