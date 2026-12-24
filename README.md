# EVE Combat Tool

Client-side EVE Online combat analyzer. No backend — everything runs in the browser.

## Setup

1. Register an app at https://developers.eveonline.com/
   - Callback URL: `http://localhost:8000/`
   - Scopes: `esi-assets.read_assets.v1`, `esi-skills.read_skills.v1`, `esi-fittings.read_fittings.v1`
2. Paste your Client ID into `auth.js` (replace `REPLACE_WITH_YOUR_CLIENT_ID`)
3. Run locally: