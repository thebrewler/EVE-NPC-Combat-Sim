// combat.js — EVE NPC Combat Sim
// Ported from CONTEXT.md + corrected per pyfa/EVE mechanics

// ========== TURRET ==========

/**
 * Chance to hit for turrets.
 * Formula from CONTEXT.md, confirmed by pyfa-derived implementations.
 */
function turretChanceToHit(range, optimal, falloff, transversal, turretSigRes, targetSig, tracking) {
  const omega = transversal / range;  // 角速度
  const rangeTerm = Math.max(0, range - optimal) / falloff;
  const trackingTerm = (omega * turretSigRes) / (targetSig * tracking);
  return Math.pow(0.5, rangeTerm * rangeTerm + trackingTerm * trackingTerm);
}

/**
 * Expected damage multiplier for turrets, given chance-to-hit.
 * CRITICAL: chance-to-hit is NOT the damage multiplier.
 * EVE rolls 0.5–1.5 per hit; 1% of shots are wrecking (3x).
 * Formula from pyfa / EVE University, confirmed by multiple implementations.
 */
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

/**
 * Applied damage factor for missiles.
 * Formula: min(1, S/E, (S*Ve/(E*Vt))^drf)
 * drf = aoeDamageReductionFactor (attr 1353) on the CHARGE, typically 0.6–0.9.
 */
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

/**
 * Approximation from CONTEXT.md.
 * At >= 1000m orbit, assume full speed; below that, scale linearly.
 */
function playerOrbitSpeed(maxVelocity, orbitRange) {
  if (orbitRange >= 1000) return maxVelocity;
  return maxVelocity * (orbitRange / 1000);
}

// ========== TTK ==========

/**
 * Passive TTK (no active tank).
 * effectiveDps = sum of (dps * resonance) across damage types.
 * resonance: 0.1 = 90% resist, 1.0 = 0% resist.
 */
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

/**
 * TTK with active tank.
 * If repRate >= incomingDps, target is immortal (Infinity).
 */
function ttkWithActiveTank(passiveEhp, incomingDps, repRate) {
  if (repRate >= incomingDps) return Infinity;
  return passiveEhp / (incomingDps - repRate);
}

// ========== NPC DAMAGE PROFILES ==========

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

// ========== STATIC BATTLE SIM ==========

/**
 * Compare player TTK on NPC vs NPC TTK on player.
 * Returns { winner, playerTtk, npcTtk }.
 */
function simulateStaticBattle(player, npc) {
  // player: { hpLayers, dpsProfile, activeRep }
  // npc:    { hpLayers, dpsProfile, activeRep }

  const playerTtk = ttkPassive(npc.hpLayers, player.dpsProfile);
  const npcTtk = ttkPassive(player.hpLayers, npc.dpsProfile);

  let winner = 'draw';
  if (playerTtk < npcTtk) winner = 'player';
  else if (npcTtk < playerTtk) winner = 'npc';

  return { winner, playerTtk, npcTtk };
}

// Perfil de dano por facção (fonte: EVE University Wiki)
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