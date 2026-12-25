// combat.js — EVE NPC Combat Sim
// Ported from CONTEXT.md + corrected per pyfa/EVE mechanics

// ========== TURRET ==========

function turretChanceToHit(range, optimal, falloff, transversal, turretSigRes, targetSig, tracking) {
  const omega = transversal / range;
  const rangeTerm = Math.max(0, range - optimal) / falloff;
  const trackingTerm = (omega * turretSigRes) / (targetSig * tracking);
  return Math.pow(0.5, rangeTerm * rangeTerm + trackingTerm * trackingTerm);
}

function turretDamageMultiplier(chanceToHit) {
  const wreckingChance = Math.min(chanceToHit, 0.01);
  const wreckingPart = wreckingChance * 3;
  const normalChance = chanceToHit - wreckingChance;
  let normalPart = 0;
  if (normalChance > 0) {
    const avgRoll = (0.01 + chanceToHit) / 2 + 0.49;
    normalPart = normalChance * avgRoll;
  }
  return normalPart + wreckingPart;
}

// ========== MISSILE ==========

function missileApplicationFactor(targetSig, explosionRadius, targetVelocity, explosionVelocity, drf) {
  const factors = [1];
  if (explosionRadius > 0) {
    factors.push(targetSig / explosionRadius);
  }
  if (targetVelocity > 0 && explosionVelocity > 0 && explosionRadius > 0) {
    const speedTerm = Math.pow(
      (explosionVelocity * targetSig) / (explosionRadius * targetVelocity),
      drf
    );
    factors.push(speedTerm);
  }
  return Math.min(...factors);
}

// ========== PLAYER ORBIT SPEED ==========

function playerOrbitSpeed(maxVelocity, orbitRange) {
  if (orbitRange >= 1000) return maxVelocity;
  return maxVelocity * (orbitRange / 1000);
}

// ========== TTK ==========

function ttkPassive(targetHpLayers, incomingDpsProfile) {
  let totalTtk = 0;
  for (const layer of targetHpLayers) {
    let effectiveDps = 0;
    for (const dmgType of ['em', 'thermal', 'kinetic', 'explosive']) {
      const dps = incomingDpsProfile[dmgType] || 0;
      const res = layer.resonance[dmgType] ?? 1;
      effectiveDps += dps * res;
    }
    if (effectiveDps <= 0) return Infinity;
    totalTtk += layer.hp / effectiveDps;
  }
  return totalTtk;
}

function ttkWithActiveTank(passiveEhp, incomingDps, repRate) {
  if (repRate >= incomingDps) return Infinity;
  return passiveEhp / (incomingDps - repRate);
}

// ========== NPC DAMAGE PROFILES (old, kept for reference) ==========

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

// ========== FACTION DAMAGE PROFILES (EVE University Wiki) ==========

const FACTION_DAMAGE_PROFILES = {
  'Guristas Pirates':    { kinetic: 0.79, thermal: 0.18 },
  'Blood Raiders':       { em: 0.50, thermal: 0.48 },
  'Angel Cartel':        { explosive: 0.62, kinetic: 0.22 },
  'Sansha\'s Nation':    { em: 0.53, thermal: 0.47 },
  'Serpentis':           { thermal: 0.55, kinetic: 0.45 },
  'Mordu\'s Legion':     { kinetic: 0.70, thermal: 0.30 },
  'Amarr Empire':        { em: 0.47, thermal: 0.42 },
  'Caldari State':       { kinetic: 0.51, thermal: 0.48 },
  'Minmatar Republic':   { explosive: 0.50, kinetic: 0.31 },
  'Gallente Federation': { kinetic: 0.60, thermal: 0.39 },
  'Triglavian Collective': { thermal: 0.60, explosive: 0.40 },
};

// ========== STATIC BATTLE SIM ==========

function simulateStaticBattle(player, npc) {
  const playerTtk = ttkPassive(npc.hpLayers, player.dpsProfile);
  const npcTtk = ttkPassive(player.hpLayers, npc.dpsProfile);

  let winner = 'draw';
  if (playerTtk < npcTtk) winner = 'player';
  else if (npcTtk < playerTtk) winner = 'npc';

  return { winner, playerTtk, npcTtk };
}