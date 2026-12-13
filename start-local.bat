@echo off
cd /d "%~dp0"
echo === FixMe local setup (frontend) ===
bun setup-local.ts
echo === Starting local site on http://localhost:3000 ===
bun local-dev-server.ts
pause
