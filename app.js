import { login, handleCallback, getValidToken } from './auth.js';
import { getShips, getFittings, getType, extractShipStats } from './esi.js';

const statusEl = document.getElementById('status');
const loginBtn = document.getElementById('login');
const logoutBtn = document.getElementById('logout');
const output = document.getElementById('output');

async function init() {
  try {
    await handleCallback();
  } catch (e) {
    statusEl.textContent = 'Login failed: ' + e.message;
    console.error(e);
    return;
  }

  const token = await getValidToken();
  if (!token) {
    statusEl.textContent = 'Not logged in';
    loginBtn.classList.remove('hidden');
    return;
  }

  const r = await fetch('https://login.eveonline.com/v2/oauth/verify', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) {
    statusEl.textContent = `Token invalid (${r.status}) — try logging out and back in`;
    logoutBtn.classList.remove('hidden');
    return;
  }

  const data = await r.json();
  statusEl.textContent = `Logged in as ${data.CharacterName} (${data.CharacterID})`;
  logoutBtn.classList.remove('hidden');
  output.classList.remove('hidden');
  output.textContent = 'Loading ships...';

  try {
    const ships = await getShips(token, data.CharacterID, (i, total, phase) => {
      output.textContent = `Loading ${phase}... ${i}/${total}`;
    });

    output.textContent = 'Loading ship stats...';
    const statsByType = new Map();
    for (const ship of ships) {
      try {
        const typeInfo = await getType(ship.typeId);
        statsByType.set(ship.typeId, extractShipStats(typeInfo));
      } catch (e) {
        console.warn(`Could not extract stats for ${ship.name}:`, e);
      }
    }

    displayShips(ships, statsByType);
  } catch (e) {
    output.textContent = 'Error: ' + e.message;
    console.error(e);
  }
}

function pct(resonance) {
  // resonance 0.1 = 90% resist, 1.0 = 0% resist
  return Math.round((1 - resonance) * 100);
}

function displayShips(ships, statsByType) {
  if (ships.length === 0) {
    output.textContent = 'No ships found.';
    return;
  }

  let text = `Found ${ships.length} ship types:\n\n`;

  for (const ship of ships) {
    const s = statsByType.get(ship.typeId);
    text += `${ship.name} (type ${ship.typeId}) — ${ship.count}×\n`;

    if (s) {
      text += `  EHP:       ${s.ehp.toLocaleString()} (base, no skills/modules)\n`;
      text += `  Shield:    ${s.shield} HP  ` +
        `(EM ${pct(s.shieldRes.em)}% / TH ${pct(s.shieldRes.thermal)}% / ` +
        `KI ${pct(s.shieldRes.kinetic)}% / EX ${pct(s.shieldRes.explosive)}%)\n`;
      text += `  Armor:     ${s.armor} HP  ` +
        `(EM ${pct(s.armorRes.em)}% / TH ${pct(s.armorRes.thermal)}% / ` +
        `KI ${pct(s.armorRes.kinetic)}% / EX ${pct(s.armorRes.explosive)}%)\n`;
      text += `  Structure: ${s.structure} HP  ` +
        `(EM ${pct(s.structRes.em)}% / TH ${pct(s.structRes.thermal)}% / ` +
        `KI ${pct(s.structRes.kinetic)}% / EX ${pct(s.structRes.explosive)}%)\n`;
      text += `  Speed:     ${Math.round(s.speed)} m/s\n`;
      text += `  Signature: ${s.signature} m\n`;
      text += `  Capacitor: ${Math.round(s.capacitor)} GJ\n`;
    } else {
      text += `  (stats unavailable)\n`;
    }
    text += '\n';
  }

  output.textContent = text;
}

loginBtn.onclick = () => login();
logoutBtn.onclick = () => {
  localStorage.clear();
  location.reload();
};

init();