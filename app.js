import { login, handleCallback, getValidToken } from './auth.js';
import { getShips, getFittings, getType, extractShipStats } from './esi.js';

const statusEl = document.getElementById('status');
const loginBtn = document.getElementById('login');
const logoutBtn = document.getElementById('logout');
const output = document.getElementById('output');
const playerShipSelect = document.getElementById('playerShip');

let statsByType = new Map();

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
    statsByType = new Map();
    for (const ship of ships) {
      try {
        const typeInfo = await getType(ship.typeId);
        statsByType.set(ship.typeId, extractShipStats(typeInfo));
      } catch (e) {
        console.warn(`Could not extract stats for ${ship.name}:`, e);
      }
    }

    // Populate player ship dropdown
    playerShipSelect.innerHTML = '<option value="">-- Select a ship --</option>';
    for (const ship of ships) {
      const opt = document.createElement('option');
      opt.value = ship.typeId;
      opt.textContent = `${ship.name} (type ${ship.typeId})`;
      playerShipSelect.appendChild(opt);
    }

    displayShips(ships, statsByType);
  } catch (e) {
    output.textContent = 'Error: ' + e.message;
    console.error(e);
  }
}

function pct(resonance) {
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
      text += `  Shield:    ${s.shield} HP  (EM ${pct(s.shieldRes.em)}% / TH ${pct(s.shieldRes.thermal)}% / KI ${pct(s.shieldRes.kinetic)}% / EX ${pct(s.shieldRes.explosive)}%)\n`;
      text += `  Armor:     ${s.armor} HP  (EM ${pct(s.armorRes.em)}% / TH ${pct(s.armorRes.thermal)}% / KI ${pct(s.armorRes.kinetic)}% / EX ${pct(s.armorRes.explosive)}%)\n`;
      text += `  Structure: ${s.structure} HP  (EM ${pct(s.structRes.em)}% / TH ${pct(s.structRes.thermal)}% / KI ${pct(s.structRes.kinetic)}% / EX ${pct(s.structRes.explosive)}%)\n`;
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

// ========== NPC Combat Sim ==========
document.getElementById('simulate')?.addEventListener('click', async () => {
  const input = document.getElementById('npcTypeId').value.trim();
  const out = document.getElementById('simOutput');
  out.textContent = 'Loading...';

  // 1. Extract type_id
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
    // 2. Fetch NPC type from ESI
    const resp = await fetch(`https://esi.evetech.net/latest/universe/types/${typeId}/?datasource=tranquility`);
    if (!resp.ok) throw new Error(`ESI retornou ${resp.status}`);
    const typeData = await resp.json();

    // 3. Extract dogma attributes
    const attrs = {};
    (typeData.dogma_attributes || []).forEach(a => { attrs[a.attribute_id] = a.value; });

    // 4. Build NPC HP layers
    const npc = {
      name: typeData.name,
      typeId: typeId,
      hpLayers: [
        { hp: attrs[263] || 0, resonance: { em: attrs[271] || 1, thermal: attrs[272] || 1, kinetic: attrs[273] || 1, explosive: attrs[274] || 1 } },
        { hp: attrs[265] || 0, resonance: { em: attrs[267] || 1, thermal: attrs[268] || 1, kinetic: attrs[269] || 1, explosive: attrs[270] || 1 } },
        { hp: attrs[9] || 0, resonance: { em: attrs[113] || 1, thermal: attrs[114] || 1, kinetic: attrs[115] || 1, explosive: attrs[116] || 1 } },
      ],
      dpsProfile: null,
    };

// 5. Ler atributos de dano do typeData (já obtido do ESI)
// Atributos: 114=EM, 116=Explosive, 117=Kinetic, 118=Thermal
// 51=rate of fire (ms), 64=damage modifier
const emDmg = attrs[114] || 0;
const expDmg = attrs[116] || 0;
const kinDmg = attrs[117] || 0;
const thDmg = attrs[118] || 0;
const rof = attrs[51] || 0;      // Rate of fire em milissegundos
const dmgMod = attrs[64] || 0;   // Damage modifier

let npcDpsProfile = null;

// Se todos os atributos de dano existirem, calcular DPS real
if (rof > 0 && dmgMod > 0 && (emDmg + expDmg + kinDmg + thDmg) > 0) {
  const rofSeconds = rof / 1000;  // Converter ms para segundos
  npcDpsProfile = {
    em: (emDmg * dmgMod) / rofSeconds,
    thermal: (thDmg * dmgMod) / rofSeconds,
    kinetic: (kinDmg * dmgMod) / rofSeconds,
    explosive: (expDmg * dmgMod) / rofSeconds,
  };
}

// Fallback: tabela de facções (apenas quando atributos de arma estão ausentes)
if (!npcDpsProfile) {
  const groupResp = await fetch(`https://esi.evetech.net/latest/universe/groups/${typeData.group_id}/?datasource=tranquility`);
  const groupData = await groupResp.json();
  for (const [faction, profile] of Object.entries(FACTION_DAMAGE_PROFILES)) {
    if (groupData.name.includes(faction) || typeData.name.includes(faction)) {
      // Converter proporções da facção para DPS aproximado (assumindo 100 DPS total como placeholder)
      npcDpsProfile = {
        em: (profile.em || 0) * 100,
        thermal: (profile.thermal || 0) * 100,
        kinetic: (profile.kinetic || 0) * 100,
        explosive: (profile.explosive || 0) * 100,
      };
      break;
    }
  }
  if (!npcDpsProfile) {
    npcDpsProfile = { em: 25, thermal: 25, kinetic: 25, explosive: 25 };
  }
}

npc.dpsProfile = npcDpsProfile;

    // 7. Build player from selected ship
    const selectedTypeId = parseInt(playerShipSelect.value, 10);
    const playerStats = statsByType.get(selectedTypeId);
    if (!playerStats) {
      out.textContent = 'Selecione uma nave primeiro (faça login e carregue as naves).';
      return;
    }

    const player = {
      hpLayers: [
        { hp: playerStats.shield, resonance: playerStats.shieldRes },
        { hp: playerStats.armor, resonance: playerStats.armorRes },
        { hp: playerStats.structure, resonance: playerStats.structRes },
      ],
      dpsProfile: { em: 50, thermal: 50, kinetic: 50, explosive: 50 }, // placeholder until weapon data added
    };

    // 8. Simulate
    const result = simulateStaticBattle(player, npc);

    // 9. Display
    out.textContent = JSON.stringify({
      npc: npc.name,
      typeId: npc.typeId,
      npcHP: {
        shield: npc.hpLayers[0].hp,
        armor: npc.hpLayers[1].hp,
        structure: npc.hpLayers[2].hp,
      },
      npcDpsProfile: npc.dpsProfile,
      playerShip: playerShipSelect.options[playerShipSelect.selectedIndex].text,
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