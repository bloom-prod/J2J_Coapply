# J2J — Save this job (browser extension)

One click on any job posting saves it to your J2J tracker. It works in Chrome, Edge, Arc and Brave (Manifest V3).

## Install (unpacked)
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick this `extension/` folder.
3. In J2J, go to **Settings → Connected agents** and create a token with `applications:read` + `applications:write`.
4. Click the extension icon, paste your J2J address and the token, then save.

## Use
Open a posting (Greenhouse, Lever, Ashby, Workday or a company careers page) and click the icon, or press **Alt+Shift+J**.
- The extension reads the page through `POST /api/v1/applications/from-url?dry_run=1`.
- Check the company and role, pick *Want to Apply* or *Applied*, then save.

The token is stored only in the extension's local storage. Revoke it any time from Settings.
