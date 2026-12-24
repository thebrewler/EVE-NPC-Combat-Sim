Context File — EVE NPC Combat Sim
Save this as CONTEXT.md in your repo root. It's a handoff document — everything needed to resume development later, or to onboard another developer/AI.

# EVE NPC Combat Sim — Development Context

**Repo:** https://github.com/thebrewler/EVE-NPC-Combat-Sim
**Owner:** thebrewler
**Last updated:** [fill in date]
**Status:** Working — login, ship list, ship stats all functional

---

## 1. Project Goal

A **client-side** EVE Online tool that:

1. Logs into a player's EVE account via SSO
2. Fetches their ships and hangar contents
3. Displays ship stats (HP, resists, speed, EHP)
4. Lets the user paste an everef.net type URL (e.g. `https://everef.net/types/37462`)
5. Simulates a static 1v1 battle between the player's ship and an NPC
6. Recommends the best orbit range per ammo type in cargo

**No backend.** Everything runs in the browser. Hosted on GitHub Pages (eventually).

---

## 2. Architecture Decisions

| Decision | Choice | Why |
|---|---|---|
| Backend | **None** | ESI is CORS-enabled; SSO supports PKCE (no client secret) |
| Framework | **None** | Plain HTML + JS modules. No build step, no npm. |
| Data source | **ESI only** | No SDE needed. `/universe/types/{id}/` has all dogma attributes. |
| Auth | **PKCE OAuth** | Safe for public clients — no client secret |
| Token storage | **localStorage** | Fine for personal tool |
| Type cache | **localStorage** (`esi_type_cache_v1`) | Avoids re-fetching 930+ types on every reload |
| Local dev server | `python -m http.server 8000` | Simple, matches registered callback URL |

---

## 3. File Structure


EVE-NPC-Combat-Sim/
├── index.html      # Page shell + styles
├── auth.js         # EVE SSO PKCE flow
├── esi.js          # ESI API calls + caching + stat extraction
├── app.js          # Main UI logic
├── CONTEXT.md      # This file
└── README.md       # Setup instructions

---

## 4. Current State — What Works

### ✅ Login flow
- PKCE OAuth against `login.eveonline.com`
- Token stored in `localStorage`
- Auto-refresh on expiry
- Verify via `https://login.eveonline.com/v2/oauth/verify` (NOT esi.evetech.net — that endpoint doesn't exist)

### ✅ Ship fetching
- `GET /characters/{id}/assets/` (paginated)
- Groups by `type_id`
- Fetches type info for each unique type (cached in `localStorage`)
- Fetches group info to filter to `category_id === 6` (Ship)
- **Note:** `/universe/types/{id}/` does NOT return `category_id` — must fetch `/universe/groups/{group_id}/` to get it

### ✅ Saved fittings
- `GET /characters/{id}/fittings/`
- Displays modules per saved fit with slot names
- **Caveat:** only shows *saved* fits, not what's actually fitted. Ships without saved fits show `(no saved fits)`.

### ✅ Ship stats
- Extracts from `dogma_attributes` (already in type cache — no extra API calls)
- Displays: EHP, shield/armor/structure HP + resists, speed, signature, capacitor
- **Note:** base stats only — no skills, no modules, no rigs applied

---

## 5. Key Technical Details

### ESI Endpoints Used

| Endpoint | Purpose |
|---|---|
| `GET /latest/characters/{id}/assets/` | Hangar contents (paginated, `X-Pages` header) |
| `GET /latest/characters/{id}/fittings/` | Saved fits |
| `GET /latest/universe/types/{id}/` | Type info + `dogma_attributes` |
| `GET /latest/universe/groups/{id}/` | Group info (has `category_id`) |
| `GET /latest/universe/stations/{id}/` | NPC station names (not yet used) |
| `GET /latest/universe/structures/{id}/` | Citadel names (needs extra scope, not yet used) |

### SSO Endpoints

| Endpoint | Purpose |
|---|---|
| `https://login.eveonline.com/v2/oauth/authorize` | Login redirect |
| `https://login.eveonline.com/v2/oauth/token` | Code→token, refresh |
| `https://login.eveonline.com/v2/oauth/verify` | Token verification (returns CharacterID, CharacterName, Scopes) |

### OAuth Scopes (registered at developers.eveonline.com)


esi-assets.read_assets.v1
esi-skills.read_skills.v1
esi-fittings.read_fittings.v1

**Note:** `esi-location.read_location.v1` was removed — not needed.

### Registered Callback URLs

- `http://localhost:8000/` (local dev)

**When deploying:** add `https://thebrewler.github.io/EVE-NPC-Combat-Sim/` as a second callback URL in the EVE app.

### Attribute ID → Name Map (in `esi.js`)

```js
const ATTRIBUTES = {
  9:   'structureHP',
  263: 'shieldCapacity',
  265: 'armorHP',
  271: 'shieldEmDamageResonance',
  272: 'shieldThermalDamageResonance',
  273: 'shieldKineticDamageResonance',
  274: 'shieldExplosiveDamageResonance',
  267: 'armorEmDamageResonance',
  268: 'armorThermalDamageResonance',
  269: 'armorKineticDamageResonance',
  270: 'armorExplosiveDamageResonance',
  113: 'emDamageResonance',
  114: 'thermalDamageResonance',
  115: 'kineticDamageResonance',
  116: 'explosiveDamageResonance',
  37:  'maxVelocity',
  552: 'signatureRadius',
  482: 'capacitorCapacity',
  283: 'droneBandwidth',
  284: 'droneCapacity',
};

Slot Flag → Name Map (in app.js)
const SLOT_NAMES = {
  5: 'Cargo', 7: 'Drone Bay',
  11: 'Low 1', 12: 'Low 2', 13: 'Low 3', 14: 'Low 4',
  15: 'Low 5', 16: 'Low 6', 17: 'Low 7', 18: 'Low 8',
  19: 'Mid 1', 20: 'Mid 2', 21: 'Mid 3', 22: 'Mid 4',
  23: 'Mid 5', 24: 'Mid 6', 25: 'Mid 7', 26: 'Mid 8',
  27: 'High 1', 28: 'High 2', 29: 'High 3', 30: 'High 4',
  31: 'High 5', 32: 'High 6', 33: 'High 7', 34: 'High 8',
  87: 'Rig 1', 92: 'Rig 2', 93: 'Rig 3',
  125: 'Subsystem 1', 128: 'Subsystem 2', 129: 'Subsystem 3', 130: 'Subsystem 4',
};

EHP Formula
EHP = shield / avg(shield_res) + armor / avg(armor_res) + structure / avg(struct_res)

where resonance 0.1 = 90% resist, 1.0 = 0% resist


6. Known Limitations / Caveats























































LimitationImpactPlanned FixNo skills appliedEHP/DPS off by 20–50%Fetch /characters/{id}/skills/, apply bonusesNo module bonusesFitted ship EHP is 2–4× nakedParse fittings, apply module/rig bonusesSaved fits onlyShips without saved fits show no modulesAdd EFT import fallbackNo location namesShows raw IDs like 60008494Fetch /universe/stations/{id}/Citadel names need scopeStructures show as IDsAdd esi-universe.read_structures.v1 scopeNo combat sim yetCan't simulate battlesPort Python math → combat.jsNo NPC input yetCan't pick a targetAdd everef URL input → fetch NPC statsNo orbit recommendationCan't optimize ammoAdd per-ammo orbit calculatorNot deployedOnly works on localhostPush to GitHub Pages

7. Combat Math — Already Designed (Python)
These functions were designed in earlier conversation and need to be ported to JS in combat.js:
Turret hit chance
chance = 0.5 ^ (range_term + tracking_term)
range_term    = (max(0, R - optimal) / falloff)^2
tracking_term = (ω * turret_sig_res / (target_sig * tracking))^2
ω             = transversal_velocity / R

Missile damage multiplier
mult = min(1, S/E, (S/E * Ve/Vt)^(ln(drf)/ln(5.5)))
S = target sig, Vt = target velocity
E, Ve, drf = ammo explosion stats

Player orbit speed (approximation)
if R >= 1000m: speed = max_velocity
else: speed = max_velocity * (R / 1000)

TTK (time to kill)
TTK = sum over layers of (hp / effective_dps)
effective_dps = sum(dps * resonance) for each damage type

TTK with active tank
if rep_rate >= incoming_dps: TTK = inf (immortal)
else: TTK = passive_ehp / (incoming_dps - rep_rate)

Static battle sim

Compute player TTK on NPC
Compute NPC TTK on player
Winner = whoever's TTK is smaller
Flag special abilities (neut, ECM, ramping damage)

NPC damage profiles (community table)
const DAMAGE_PROFILES = {
  'Blood Raiders':   { em: 0.5, thermal: 0.5 },
  'Sansha':          { em: 0.5, thermal: 0.5 },
  'Guristas':        { kinetic: 0.5, thermal: 0.5 },
  'Angel Cartel':    { explosive: 0.5, kinetic: 0.5 },
  'Serpentis':       { thermal: 0.5, kinetic: 0.5 },
  'Rogue Drones':    { em: 0.25, thermal: 0.25, kinetic: 0.25, explosive: 0.25 },
  'Sleepers':        { em: 0.25, thermal: 0.25, kinetic: 0.25, explosive: 0.25 },
  'Triglavian':      { thermal: 0.5, explosive: 0.5 },
  'Mordus Legion':   { kinetic: 0.5, thermal: 0.5 },
  'ORE':             { kinetic: 0.5, thermal: 0.5 },
};


8. Next Steps (in order)

Skills fetch — GET /characters/{id}/skills/ — needed for skill bonuses
Module bonuses — apply fitted module/rig effects to base stats
Port combat math — Python functions → combat.js
NPC input — everef URL → extract type_id → fetch NPC stats
Static battle sim — wire up simulateStaticBattle(player, npc)
Orbit recommendation — per-ammo optimal orbit calculator
Location names — resolve station/structure IDs
Deploy — GitHub Pages + register production callback URL


9. Environment Setup (Windows)
Prerequisites

Python 3.x installed (with "Add to PATH" checked during install)
GitHub Desktop installed
Chrome (for testing)

Run locally
# From repo folder
python -m http.server 8000

Then open http://localhost:8000/ in Chrome.
The terminal must stay open while using the app.
Push changes

Open GitHub Desktop
Review changes on left
Write commit message
Commit to main → Push origin


10. EVE App Registration
URL: https://developers.eveonline.com/

Name: EVE Combat Tool
Callback URL: http://localhost:8000/ (exact, with trailing slash)
Application type: Authorization Code
Scopes:

esi-assets.read_assets.v1
esi-skills.read_skills.v1
esi-fittings.read_fittings.v1



Client ID is hardcoded in auth.js as CLIENT_ID. Never commit a client secret — PKCE doesn't use one.

11. Common Errors & Fixes


















































ErrorCauseFixToken invalid (404)Wrong verify URLUse login.eveonline.com/v2/oauth/verify, not esi.evetech.netredirect_uri mismatchCallback URL doesn't matchCheck trailing slash in EVE app settingsNo ships foundFiltering by category_id on type (doesn't exist)Fetch group, check group.category_id === 6Missing esi-assets.read_assets.v1 scopeScope not grantedLog out, log back inCORS blocked on chrome://Ran fetch in Chrome internal pageUse http://localhost:8000/CORS blocked on file://Opened HTML directlyUse python -m http.server 8000'python' is not recognizedPATH not setReinstall Python, check "Add to PATH"localStorage fullToo many cached typesClear localStorage, or increase cache strategy

12. Testing Checklist
After each change, verify:

 http://localhost:8000/ loads without errors
 Login still works (or already logged in)
 Console (F12) has no red errors
 Ship list displays
 Stats look reasonable (Rifter EHP ~1,200; Caracal Navy EHP ~9,500)
 Fittings display for ships that have saved fits
 Hard refresh (Ctrl+Shift+R) doesn't break anything


13. Reference Numbers (sanity checks)













































ShipType IDBase EHPShieldArmorStructureSpeedSigAmarr Shuttle111346302351951650025Caracal Navy Issue176349,4793,0001,9502,250210125Rifter587~1,24745045045034035
If these change dramatically, something broke in the attribute map or EHP formula.

14. Useful Links

ESI docs: https://esi.evetech.net/ui/
EVE SSO docs: https://docs.esi.evetech.net/docs/sso/
Developer portal: https://developers.eveonline.com/
everef.net: https://everef.net/ (type browser — user input source)
EVE Uni wiki: https://wiki.eveuniversity.org/ (NPC damage profiles)
Pyfa (reference implementation): https://github.com/pyfa-org/Pyfa


15. Conversation History Summary
Development was done step-by-step with an AI assistant:

Architecture discussion — decided client-side only (no backend)
CORS verification — confirmed ESI + SSO work from browser
Auth implementation — PKCE flow, token storage, refresh
Ship fetching — assets endpoint, group filtering
Fittings — saved fits display
Stats extraction — dogma attributes → EHP, resists, speed
Combat math design — TTK, orbit recommendation, NPC profiles (Python, not yet ported)
Current state — all data fetching works; combat sim not yet built

The hard part (math) is designed. The remaining work is plumbing.

---

## How to Use This File

1. **Save it** as `CONTEXT.md` in your repo root (same folder as `index.html`)
2. **Commit and push** it via GitHub Desktop
3. **Next session:** paste this file's contents (or point the AI at it) to resume development without re-explaining everything

If you want, I can also create a shorter `README.md` version — a public-facing one that just explains what the tool is and how to run it, without the internal dev notes. Just say the word.