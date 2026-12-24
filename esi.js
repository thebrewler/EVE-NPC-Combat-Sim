// ESI API calls — all client-side, no backend

const typeCache = new Map();
const groupCache = new Map();
const TYPE_CACHE_KEY = 'esi_type_cache_v1';

// Load cached types from localStorage on startup
function loadTypeCache() {
  try {
    const stored = JSON.parse(localStorage.getItem(TYPE_CACHE_KEY) || '{}');
    for (const [id, data] of Object.entries(stored)) {
      typeCache.set(Number(id), data);
    }
  } catch (e) {
    console.warn('Could not load type cache:', e);
  }
}

function saveTypeCache() {
  try {
    const obj = {};
    for (const [id, data] of typeCache) obj[id] = data;
    localStorage.setItem(TYPE_CACHE_KEY, JSON.stringify(obj));
  } catch (e) {
    console.warn('Could not save type cache (probably localStorage full):', e);
  }
}

loadTypeCache();

export async function getAssets(token, characterId) {
  const all = [];
  let page = 1;
  while (true) {
    const r = await fetch(
      `https://esi.evetech.net/latest/characters/${characterId}/assets/?page=${page}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (r.status === 403) {
      throw new Error('Missing esi-assets.read_assets.v1 scope');
    }
    if (!r.ok) {
      throw new Error(`Assets fetch failed: ${r.status}`);
    }
    const data = await r.json();
    all.push(...data);
    const pages = Number(r.headers.get('X-Pages') || 1);
    if (page >= pages) break;
    page++;
  }
  return all;
}

export async function getType(typeId) {
  if (typeCache.has(typeId)) return typeCache.get(typeId);
  const r = await fetch(`https://esi.evetech.net/latest/universe/types/${typeId}/`);
  if (!r.ok) throw new Error(`Type ${typeId} fetch failed: ${r.status}`);
  const data = await r.json();
  typeCache.set(typeId, data);
  return data;
}

export async function getGroup(groupId) {
  if (groupCache.has(groupId)) return groupCache.get(groupId);
  const r = await fetch(`https://esi.evetech.net/latest/universe/groups/${groupId}/`);
  if (!r.ok) throw new Error(`Group ${groupId} fetch failed: ${r.status}`);
  const data = await r.json();
  groupCache.set(groupId, data);
  return data;
}

export async function getShips(token, characterId, onProgress) {
  const assets = await getAssets(token, characterId);

  // Group assets by type_id
  const byType = new Map();
  for (const asset of assets) {
    if (!byType.has(asset.type_id)) byType.set(asset.type_id, []);
    byType.get(asset.type_id).push(asset);
  }

  // Fetch type info for each unique type_id
  const types = new Map();
  let i = 0;
  const total = byType.size;
  for (const typeId of byType.keys()) {
    i++;
    if (onProgress) onProgress(i, total, 'types');
    try {
      const typeInfo = await getType(typeId);
      types.set(typeId, typeInfo);
    } catch (e) {
      console.warn(`Could not fetch type ${typeId}:`, e);
    }
  }
  saveTypeCache();

  // Collect unique group_ids
  const groupIds = new Set();
  for (const typeInfo of types.values()) {
    if (typeInfo.group_id) groupIds.add(typeInfo.group_id);
  }

  // Fetch each unique group (much fewer than types — usually 50–150)
  const groups = new Map();
  let gi = 0;
  const gTotal = groupIds.size;
  for (const groupId of groupIds) {
    gi++;
    if (onProgress) onProgress(gi, gTotal, 'groups');
    try {
      const groupInfo = await getGroup(groupId);
      groups.set(groupId, groupInfo);
    } catch (e) {
      console.warn(`Could not fetch group ${groupId}:`, e);
    }
  }

  // Filter to ships (category_id === 6)
  const ships = [];
  for (const [typeId, typeInfo] of types) {
    const group = groups.get(typeInfo.group_id);
    if (group && group.category_id === 6) {
      const items = byType.get(typeId);
      ships.push({
        typeId,
        name: typeInfo.name,
        items,
        count: items.length,
      });
    }
  }

  return ships;
}

export async function getFittings(token, characterId) {
  const r = await fetch(
    `https://esi.evetech.net/latest/characters/${characterId}/fittings/`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (r.status === 403) {
    throw new Error('Missing esi-fittings.read_fittings.v1 scope');
  }
  if (!r.ok) {
    throw new Error(`Fittings fetch failed: ${r.status}`);
  }
  return r.json();
}