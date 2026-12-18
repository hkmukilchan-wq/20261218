# 🥁 Beat Box Battle (GitHub Pages edition)

A 60-second multiplayer rhythm game played with **A S W D**. This version needs **no server**. The host's browser runs the room, and players connect peer-to-peer (WebRTC via PeerJS).

## Publish on GitHub Pages
1. Go to GitHub and click **+ → New repository**. Name it `beatbox-battle`, set it to **Public**, and click **Create repository**.
2. Click **uploading an existing file**, drag in `index.html` (and this README), then click **Commit changes**.
3. Open **Settings → Pages**. Under *Build and deployment*, set **Source: Deploy from a branch** and **Branch: main / (root)**, then click **Save**.
4. Wait 1–2 minutes and refresh. Your game URL appears at the top: `https://<your-username>.github.io/beatbox-battle/`

## Play
1. Open the URL, enter your name, and click **Create room & invite**.
2. Click **Copy** and send the invite link to friends.
3. When everyone is in the lobby, click **Start**.
4. **The host must keep their tab open.** Closing it ends the room for everyone.

## Notes
- Needs internet access to load PeerJS from unpkg.com and to use the free PeerJS connection broker.
- Some strict corporate or campus networks block peer-to-peer connections. If joining keeps timing out, try a mobile hotspot or home network.
