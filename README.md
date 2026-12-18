# 🥁 Beat Box Battle — Multiplayer Rhythm Game

A web-based multiplayer beat box game: create a room, invite friends by link, play a **60-second** round using **only A, S, W, D**, and the server calculates every player's performance when time is up.

No npm install is needed. It uses only Node.js built-in modules, including a small WebSocket server.

## Run it locally
1. Install Node.js 18 or later.
2. Open a terminal in this folder and run:
   ```
   node server.js
   ```
3. Open http://localhost:3000
4. To use another port: `PORT=8080 node server.js` (Windows PowerShell: `$env:PORT=8080; node server.js`)

**Same office/LAN:** friends can open `http://<your-PC-IP>:3000`. You may need to allow Node.js through Windows Firewall.
**Over the internet:** deploy it (see below), or test with a tunnel such as `ngrok http 3000`.

## How to play
| Step | What happens |
|---|---|
| 1. Create room | Enter your name, then click **Create room & invite**. You become the HOST. |
| 2. Invite | Click **Copy** or **Share** to send the invite link (`.../?room=ABCDE`). You can also share the 5-letter code. |
| 3. Join | Friends open the link, enter their names, and click **Join**. Up to 8 players can join. |
| 4. Start | The host clicks **Start**. Everyone gets a 3-2-1 countdown and the **same beat chart**. |
| 5. Play 60s | Notes fall in 4 lanes. Press the matching key when the note reaches the line. |
| 6. Results | When time is up, the server calculates each player's score, accuracy, grade, and rank. |

| Key | Lane | Sound |
|---|---|---|
| A | 1 | Kick |
| S | 2 | Snare |
| W | 3 | Hi-hat |
| D | 4 | Clap |

Other keys are ignored. Holding a key down (auto-repeat) does not count.

## Performance calculation
| Judgement | Timing window | Points | Accuracy weight |
|---|---|---|---|
| Perfect | ±50 ms | 300 | 100% |
| Great | ±100 ms | 200 | 70% |
| Good | ±150 ms | 100 | 40% |
| Miss | outside window / not hit | 0 | 0% |

- **Score** = Perfect×300 + Great×200 + Good×100 + Max combo×10
- **Accuracy** = (Perfect×100 + Great×70 + Good×40) ÷ total notes
- **Hit rate** = notes hit ÷ total notes
- **Grade:** S ≥ 95%, A ≥ 90%, B ≥ 80%, C ≥ 70%, D ≥ 50%, F < 50%
- **Ranking:** by score, then accuracy, then max combo.

The server calculates the official result. It knows the total note count from the shared seed, counts every un-hit note as a Miss, and rejects impossible counts. If a player leaves or never reports a result, they receive a score of 0.

## Deploy (e.g. Azure App Service)
1. Create a **Linux Node 20 LTS** Web App.
2. Deploy this folder using ZIP deploy, VS Code, or GitHub.
3. Set the startup command to `node server.js`. The app reads the `PORT` environment variable automatically.
4. **Configuration → General settings → Web sockets = On.**
5. Share `https://<your-app>.azurewebsites.net`. The client switches to `wss://` automatically.

## Files
```
server.js          HTTP + WebSocket server, rooms, invites, timer, result calculation
public/index.html  Game client (lobby, canvas game, live ranking, results)
public/shared.js   Shared beat-chart generator + scoring formula (used by browser AND server)
```

## Customise
- Round length / countdown / BPM / max players: constants at the top of `server.js`
- Timing windows & points: `public/shared.js`
- Note fall speed: `APPROACH_MS` in `public/index.html`
