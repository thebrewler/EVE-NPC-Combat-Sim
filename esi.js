// ESI API calls — all client-side, no backend

const typeCache = new Map();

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

export async function getShips(token, characterId, onProgress) {
  const assets = await getAssets(token, characterId);

  // Group assets by type_id
  const byType = new Map();
  for (const asset of assets) {
    if (!byType.has(asset.type_id)) byType.set(asset.type_id, []);
    byType.get(asset.type_id).push(asset);
  }

  // Fetch type info for each unique type_id, keep only ships
  const ships = [];
  let i = 0;
  const total = byType.size;
  for (const [typeId, items] of byType) {
    i++;
    if (onProgress) onProgress(i, total);
    try {
      const typeInfo = await getType(typeId);
      if (typeInfo.category_id === 6) {  // 6 = Ship
        ships.push({
          typeId,
          name: typeInfo.name,
          items,
          count: items.length,
        });
      }
    } catch (e) {
      console.warn(`Could not fetch type ${typeId}:`, e);
    }
  }

  return ships;
}