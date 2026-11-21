@echo off
title Get the latest game changes
cd /d "%~dp0"
echo.
echo   Getting the newest version of the games from GitHub...
echo.
git pull --ff-only
if errorlevel 1 (
  echo.
  echo   Could not get the changes automatically. This usually means this computer
  echo   has changes that were not saved to GitHub yet. Ask Claude to "commit, pull and push".
) else (
  echo.
  echo   All done! Press F5 in the game to see the new version.
)
echo.
pause
