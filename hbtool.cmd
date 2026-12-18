@echo off
setlocal
if not defined HBTOOL_DB (
  set "HBTOOL_DB=%USERPROFILE%\.local\share\opencode\hbtool-dev.db"
  if defined OPENCODE_DB if not "%OPENCODE_DB%"==":memory:" (
    for %%I in ("%OPENCODE_DB%") do set "HBTOOL_DB=%%~dpIhbtool-dev.db"
  )
)
set "HBTOOL_LAUNCH_CWD=%CD%"
bun run --cwd "%~dp0packages\cli" src/bootstrap.ts %*
