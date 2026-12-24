import { login, handleCallback, getValidToken } from './auth.js';
import { getShips } from './esi.js';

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
    displayShips(ships);
  } catch (e) {
    output.textContent = 'Error loading ships: ' + e.message;
    console.error(e);
  }
}

function displayShips(ships) {
  if (ships.length === 0) {
    output.textContent = 'No ships found in hangars.';
    return;
  }

  let text = `Found ${ships.length} ship types:\n\n`;
  for (const ship of ships) {
    text += `${ship.name} (type ${ship.typeId}) — ${ship.count}×\n`;
    for (const item of ship.items) {
      const state = item.is_singleton ? 'assembled' : 'packaged';
      text += `  • location ${item.location_id} [${item.location_flag}] (${state})\n`;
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