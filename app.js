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

// ========== NPC Combat Sim (ESI official) ==========
document.getElementById('simulate')?.addEventListener('click', async () => {
  const input = document.getElementById('npcTypeId').value.trim();
  const out = document.getElementById('simOutput');
  out.textContent = 'Loading...';

  // 1. Extrair type_id
  let typeId;
  const urlMatch = input.match(/types\/(\d+)/);
  if (urlMatch) {
    typeId = parseInt(urlMatch[1], 10);
  } else if (/^\d+$/.test(input)) {
    typeId = parseInt(input, 10);
  } else {
    out.textContent = 'Digite um type_id (ex: 37462) ou link do everef.net';
    return;
  }

  try {
    // 2. Buscar atributos do NPC via ESI
    const resp = await fetch(`https://esi.evetech.net/latest/universe/types/${typeId}/?datasource=tranquility`);
    if (!resp.ok) throw new Error(`ESI retornou ${resp.status}`);
    const typeData = await resp.json();

    // 3. Extrair atributos dogma
    const attrs = {};
    (typeData.dogma_attributes || []).forEach(a => { attrs[a.attribute_id] = a.value; });

    // 4. Construir camadas de HP do NPC
    const npc = {
      name: typeData.name,
      typeId: typeId,
      hpLayers: [
        { hp: attrs[263] || 0, resonance: { em: attrs[271] || 1, thermal: attrs[272] || 1, kinetic: attrs[273] || 1, explosive: attrs[274] || 1 } },
        { hp: attrs[265] || 0, resonance: { em: attrs[267] || 1, thermal: attrs[268] || 1, kinetic: attrs[269] || 1, explosive: attrs[270] || 1 } },
        { hp: attrs[9] || 0, resonance: { em: attrs[113] || 1, thermal: attrs[114] || 1, kinetic: attrs[115] || 1, explosive: attrs[116] || 1 } },
      ],
      dpsProfile: { em: 10, thermal: 10, kinetic: 10, explosive: 10 },
    };

    // 5. Buscar group info para determinar facção
    const groupResp = await fetch(`https://esi.evetech.net/latest/universe/groups/${typeData.group_id}/?datasource=tranquility`);
    const groupData = await groupResp.json();

    // 6. Tentar corresponder facção
    for (const [faction, profile] of Object.entries(FACTION_DAMAGE_PROFILES)) {
      if (groupData.name.includes(faction) || typeData.name.includes(faction)) {
        npc.dpsProfile = profile;
        break;
      }
    }

    // 7. Construir perfil do jogador (placeholder — será refinado depois)
    const player = {
      hpLayers: [
        { hp: 1000, resonance: { em: 1, thermal: 1, kinetic: 1, explosive: 1 } },
        { hp: 1000, resonance: { em: 1, thermal: 1, kinetic: 1, explosive: 1 } },
        { hp: 1000, resonance: { em: 1, thermal: 1, kinetic: 1, explosive: 1 } },
      ],
      dpsProfile: { em: 50, thermal: 50, kinetic: 50, explosive: 50 },
    };

    // 8. Simular batalha estática
    const result = simulateStaticBattle(player, npc);

    // 9. Exibir resultado
    out.textContent = JSON.stringify({
      npc: npc.name,
      typeId: npc.typeId,
      shield: npc.hpLayers[0].hp,
      armor: npc.hpLayers[1].hp,
      structure: npc.hpLayers[2].hp,
      dpsProfile: npc.dpsProfile,
      result: {
        winner: result.winner,
        playerTtk: result.playerTtk === Infinity ? 'Infinity' : result.playerTtk.toFixed(1) + 's',
        npcTtk: result.npcTtk === Infinity ? 'Infinity' : result.npcTtk.toFixed(1) + 's',
      },
    }, null, 2);

  } catch (err) {
    out.textContent = 'Erro: ' + err.message;
  }
});