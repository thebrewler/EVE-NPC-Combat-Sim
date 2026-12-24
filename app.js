import { login, handleCallback, getValidToken } from './auth.js';
import { getShips, getFittings, getType } from './esi.js';

const statusEl = document.getElementById('status');
const loginBtn = document.getElementById('login');
const logoutBtn = document.getElementById('logout');
const output = document.getElementById('output');

// Slot flag → readable name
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

    output.textContent = 'Loading saved fittings...';
    const fittings = await getFittings(token, data.CharacterID);

    output.textContent = 'Resolving module names...';
    const moduleNames = await resolveModuleNames(fittings, (i, total) => {
      output.textContent = `Resolving module names... ${i}/${total}`;
    });

    displayShips(ships, fittings, moduleNames);
  } catch (e) {
    output.textContent = 'Error: ' + e.message;
    console.error(e);
  }
}

async function resolveModuleNames(fittings, onProgress) {
  const typeIds = new Set();
  for (const fit of fittings) {
    for (const item of fit.items) typeIds.add(item.type_id);
  }
  const names = new Map();
  let i = 0;
  for (const typeId of typeIds) {
    i++;
    if (onProgress) onProgress(i, typeIds.size);
    try {
      const info = await getType(typeId);
      names.set(typeId, info.name);
    } catch (e) {
      names.set(typeId, `Unknown (${typeId})`);
    }
  }
  return names;
}

function displayShips(ships, fittings, moduleNames) {
  if (ships.length === 0) {
    output.textContent = 'No ships found.';
    return;
  }

  // Group fittings by ship_type_id
  const fitsByShip = new Map();
  for (const fit of fittings) {
    if (!fitsByShip.has(fit.ship_type_id)) fitsByShip.set(fit.ship_type_id, []);
    fitsByShip.get(fit.ship_type_id).push(fit);
  }

  let text = `Found ${ships.length} ship types, ${fittings.length} saved fits:\n\n`;

  for (const ship of ships) {
    text += `${ship.name} (type ${ship.typeId}) — ${ship.count}×\n`;
    for (const item of ship.items) {
      const state = item.is_singleton ? 'assembled' : 'packaged';
      text += `  • location ${item.location_id} [${item.location_flag}] (${state})\n`;
    }

    const fits = fitsByShip.get(ship.typeId) || [];
    if (fits.length > 0) {
      text += `  Saved fits:\n`;
      for (const fit of fits) {
        text += `    - "${fit.name}"\n`;
        for (const item of fit.items) {
          const modName = moduleNames.get(item.type_id) || `Unknown (${item.type_id})`;
          const slot = SLOT_NAMES[item.flag] || `Flag ${item.flag}`;
          const qty = item.quantity > 1 ? ` ×${item.quantity}` : '';
          text += `      [${slot}] ${modName}${qty}\n`;
        }
      }
    } else {
      text += `  (no saved fits)\n`;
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