import { getWeaponCatalog } from './src/domain/catalog/weaponCatalog';
import { filterBuilderExpertVariants, getModsForWeapon } from './src/domain/catalog/modCatalog';
import { optimizeBuildCore, debugEvaluateExpectedEncounter, debugEvaluateFixedWindowDps, debugGetOptimizerCandidates } from './src/domain/logic/buildOptimizerCore';
import { countPolarityChanges, computeCapacity } from './src/domain/logic/capacityCalc';
import { minimizePolaritiesByCapacity, isExpectedEncounterBetter } from './src/domain/logic/buildOptimizerCore';
const weapon = getWeaponCatalog().find(w => w.name === 'Braton Prime')!;
const pool = filterBuilderExpertVariants(getModsForWeapon(weapon));
const locked = ['Serration', 'Split Chamber'].map(n => pool.filter(m => m.name === n).sort((a,b)=>b.fusionLimit-a.fusionLimit)[0]);
const options = { targetFaction: 'Corpus', targetProfileOverride: { health: 2e6, shields: 5e5, overguard: 5e5, armor: 300 },
    conditionalState: { mode: 'realistic' as const }, capacityConfig: { weaponRank: 30, hasCatalyst: true, masteryRank: 30, canOverLevel: false },
    slotPolarities: weapon.polarities, defaultSlotPolarities: weapon.polarities, allowForma: true, maxFormaCount: 3,
    lockedSlots: [...locked, ...Array(6).fill(null)], lockedSlotRanks: locked.map(m => m.fusionLimit),
    lockedSlotMask: [true, true, ...Array(6).fill(false)], optimizeArcane: false, optimizeExilus: false };
const goal = process.argv[2] === 'windowDps' ? 'windowDps' : 'timeToKill';
const start = performance.now();
const result = optimizeBuildCore(weapon, pool, goal, 8, options);
const effects = result.slots.map((m,i) => m ? m.effectsByRank[result.slotRanks[i]] ?? m.effect : null);
const score = goal === 'timeToKill' ? debugEvaluateExpectedEncounter(weapon, effects, options.targetFaction, options.targetProfileOverride, options.conditionalState).timeToKillSeconds
    : debugEvaluateFixedWindowDps(weapon, effects, options.targetFaction, options.targetProfileOverride, options.conditionalState, null, {includeStrictWindowBreakdown:true}).strictWindowBreakdown?.damagePerSecond;
console.log(JSON.stringify({goal, elapsedSeconds:(performance.now()-start)/1000, score, legal:result.capacityValid,
    forma:countPolarityChanges(weapon.polarities,result.slotPolarities), slots:result.slots.map((m,i)=>m ? `${m.name} R${result.slotRanks[i]}` : null), evaluated:result.encounterCandidatesEvaluated}));
{
    const baseline = goal === 'timeToKill' ? {score: 0, timeToKillSeconds: score as number | null} : {score: score as number, timeToKillSeconds: null};
    let best = baseline, checked = 0, change = '';
    const eligible = debugGetOptimizerCandidates(weapon, pool, goal, options);
    for (let i=2; i<8; i++) for (const candidate of [null,...eligible]) {
        const mod = candidate?.mod ?? null;
        if (mod && result.slots.some((m,j)=>j!==i && m && m.incompatibilityGroup===mod.incompatibilityGroup)) continue;
        const slots=[...result.slots], ranks=[...result.slotRanks]; slots[i]=mod; ranks[i]=candidate?.rank ?? 0;
        const layout=minimizePolaritiesByCapacity(weapon.polarities,slots,ranks,options.capacityConfig,[],undefined,3,options.lockedSlotMask).mainPolarities;
        if (computeCapacity(options.capacityConfig,layout.map(polarity=>({polarity})),slots,ranks).overCapacity) continue;
        const effects=slots.map((m,j)=>m ? m.effectsByRank[ranks[j]] ?? m.effect : null);
        const evaluation=goal==='timeToKill' ? debugEvaluateExpectedEncounter(weapon,effects,options.targetFaction,options.targetProfileOverride,options.conditionalState)
            : {damagePerSecond:debugEvaluateFixedWindowDps(weapon,effects,options.targetFaction,options.targetProfileOverride,options.conditionalState,null,{includeStrictWindowBreakdown:true}).strictWindowBreakdown?.damagePerSecond ?? 0,timeToKillSeconds:null};
        const value={score:evaluation.damagePerSecond,timeToKillSeconds:goal==='timeToKill' ? evaluation.timeToKillSeconds : null};
        checked++;
        if (isExpectedEncounterBetter(value,best)) {best=value; change=`${i}: ${mod?.name ?? 'empty'}`;}
    }
    console.log(JSON.stringify({audit:goal,checked,best,change,elapsedSeconds:(performance.now()-start)/1000}));
}
