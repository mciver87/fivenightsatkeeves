# Notes for Claude

These games are made for a kindergartner (Caden) who is learning to read, and his family.

## The games
- `index.html` — Five Nights at Keevy's Horror 3D (the original game; README.md explains it).
- `woods-tycoon/index.html` — **Woods Tycoon**, the main game Caden plays now. One big file, Three.js r128 from cdnjs.
- `woods-tycoon/story.html` — Woods Tycoon **Story Mode** (grow a tiny shop into the MEGA MALL), opened from the red STORY MODE button.

Every feature needs: the talking voice (`say()`), the yellow guide arrow (`currentGoal()`), and controller support (A = action, B = jump/back, Y = say it again). Keep words short and simple.

## The server and the saves (important!)
- The game is played through the LAN server on **the main PC (192.168.1.182)**: `Start LAN Server.bat` → `run-server.ps1` → `serve.ps1`. Players open `http://192.168.1.182:8080/woods-tycoon/index.html`.
- **Caden's progress lives on that PC's server**, in files next to the game (all git-ignored, never commit them):
  - `woods-save.txt` (+ `woods-save-old.txt`) — the main game (`/woods-save` endpoint).
  - `story-save.txt` and `story-best.txt` — Story Mode. The server never lets `story-best` go down in progress (only a real "Start the story over" can replace it).
- Changing `serve.ps1` needs the server restarted: stop the `serve.ps1` process; the `run-server.ps1` loop starts it again in about 5 seconds.
- If you work on **another computer**, the game files you change there must reach the main PC (commit + push, then `git pull` on the main PC), because that's the computer that serves the game and holds the saves. Don't run a second server with its own saves.

## Testing without hurting Caden's progress
- In a test browser tab on the server, set `resetting = true;` right away so it never saves, and clean up `localStorage` keys starting with `woods` afterwards.
- For joining/helping tests use a private room: `index.html?room=test123` so test players never show up in Caden's real game.
- After testing, check that `woods-save.txt` / `story-best.txt` weren't changed by the test.

## Things the family asked to always keep working
- **Five Nights at Keevy's:** when playing as the animatronic **Little Keevy**, pressing **Q** pops him out of Keevy's hat (and Q again hops back in). As Keevy, Q calls Little Keevy out. Don't give Q another job for animatronic players. Test: JOIN A SERVER WITH CPUS → BE AN ANIMATRONIC → LITTLE KEEVY.
- **Woods Tycoon:** Caden is the owner (he gets the crown). Customers buy anything in the stand. Platforms are round. Everyone has an owl.

## Working on two computers
- This project is the GitHub repo `mciver87/fivenightsatkeeves`. Each computer has its own copy; GitHub keeps them in step.
- Before starting work on a computer, get the latest: `git pull` (or double-click `Get latest changes.bat`).
- When done, commit and push so the other computer can get it. The main PC must pull to serve the new version.

## Style
- Don't commit unless asked. Commit messages describe what changed for the player.
