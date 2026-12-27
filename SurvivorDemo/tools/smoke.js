/* 纯逻辑冒烟检查（非人工试玩数据）：node tools/smoke.js */
const fs = require('fs');
const path = require('path');

global.window = global;
const store = {};
global.localStorage = {
    getItem: (k) => Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
};
const src = path.join(__dirname, '..', 'src');
for (const file of ['config.js', 'rng.js', 'sprites.js', 'types.js',
    'meta.js', 'platform.js', 'engine.js']) {
    // eslint-disable-next-line no-eval
    eval(fs.readFileSync(path.join(src, file), 'utf8'));
}
SR.SFX = new Proxy({}, { get: function () { return function () {}; } });
SR.Platform.init();

function assert(cond, msg) {
    if (!cond) throw new Error('FAIL: ' + msg);
}

const C = SR.CONFIG;

// 1. mulberry32 可复现
const r1 = SR.createRng(20261226);
const r2 = SR.createRng(20261226);
for (let i = 0; i < 100; ++i) assert(r1.next() === r2.next(), 'mulberry32 deterministic');
assert(SR.hashSeed('abc') === SR.hashSeed('abc'), 'hashSeed deterministic');

// 2. 伤害公式：常规 = (技能伤害*0.75 + 基础伤害*50%) * damageScale，暴击 = 常规*1.5
const baseStats = Object.assign({}, C.stats);
const expectedNormal = (50 * 0.75 + 100 * 0.5) * C.stats.damageScale;
assert(Math.abs(SR.normalDamageOf(baseStats) - expectedNormal) < 1e-6, 'normal damage formula');
assert(Math.abs(SR.critDamageOf(baseStats) - expectedNormal * 1.5) < 1e-6, 'crit damage default 1.5x');
assert(baseStats.baseDamage === 100 && baseStats.skillDamage === 50, 'initial base/skill damage');
assert(baseStats.critDamage === 1.5, 'initial crit damage multiplier');
assert(expectedNormal < C.enemies.slime.hp && expectedNormal > C.enemies.slime.hp * 0.4,
    'initial damage needs multiple hits to kill a basic slime');
assert(C.stats.attackRange <= 160 && C.stats.attackRange >= 120, 'compact attack range');
assert(Object.keys(C.statMeta).length === 11 && !('cdr' in C.statMeta) &&
    C.statMeta.attackIntervalMult.name === '减少攻击间隔',
    '11 attributes: 8 base plus lifesteal, regen, reduced attack interval and magnet');
const dmg = new SR.Game({ seed: 'dmg', characterId: 'reginald', themeId: 'hall' });
dmg.stats.critRate = 0;
assert(Math.abs(dmg.computeHitDamage(false, null).value - expectedNormal) < 1e-6, 'normal hit from stats');
dmg.stats.critRate = 1;
assert(Math.abs(dmg.computeHitDamage(false, null).value - expectedNormal * 1.5) < 1e-6, 'crit hit from stats');
dmg.stats.critRate = 0;
assert(Math.abs(dmg.computeHitDamage(false, null).value - expectedNormal) < 1e-6, 'no crit at 0 rate');

// 2b. 吸血与回血属性：单次 ≤5%、全局累计 ≤20%、回血最多到 75%
const heal = new SR.Game({ seed: 'heal', characterId: 'reginald', themeId: 'hall' });
heal.stats.lifesteal = 0.5;
heal.player.hp = 40;
assert(Math.abs(heal.lifestealBudget - heal.player.maxHp * C.stats.lifestealCardBudget) < 1e-6,
    'lifesteal budget initialized to 20% maxHp');
heal.healFromLifesteal(1000);
assert(Math.abs(heal.player.hp - (40 + heal.player.maxHp * 0.05)) < 1e-6,
    'lifesteal single heal capped at 5% maxHp');
for (let i = 0; i < 30; ++i) heal.healFromLifesteal(1000);
const budgetAfterHeal = heal.lifestealBudget;
assert(Math.abs(heal.player.hp - (40 + heal.player.maxHp * 0.20)) < 1e-6 &&
    heal.lifestealBudget < 1e-6, 'lifesteal cumulative heal capped at 20% maxHp');
heal.phase = 'upgrade';
heal.upgradeChoices = [{ statKey: 'lifesteal', statName: '吸血', delta: 0.05, tier: { border: '#fff' } }];
heal.chooseUpgrade(0);
assert(Math.abs(heal.lifestealBudget - budgetAfterHeal) < 1e-6,
    'picking lifesteal cards does not raise the 20% cumulative cap');
const regen = new SR.Game({ seed: 'regen', characterId: 'reginald', themeId: 'hall' });
regen.stats.regen = 0.2;
regen.player.hp = 20;
for (let i = 0; i < 20; ++i) regen.updatePlayer(0.5);
assert(Math.abs(regen.player.hp - regen.player.maxHp * C.stats.regenCapRatio) < 1e-6,
    'regen heals only up to 75% maxHp');

// 3. 卡牌：10%~50% 增幅划分白 / 蓝 / 紫 / 红，幸运提高高品质概率
assert(C.cards.minIncrease === 0.10 && C.cards.maxIncrease === 0.50, 'card increase range');
assert(SR.cardTierFor(0.15).id === 'common' && SR.cardTierFor(0.15).name === '普通', 'common white');
assert(SR.cardTierFor(0.25).id === 'elite' && SR.cardTierFor(0.25).name === '精英', 'elite blue');
assert(SR.cardTierFor(0.35).id === 'epic' && SR.cardTierFor(0.35).name === '史诗', 'epic purple');
assert(SR.cardTierFor(0.45).id === 'legendary' && SR.cardTierFor(0.45).name === '传说', 'legendary red');
function avgIncrease(luck, seed) {
    const rng = SR.createRng(SR.hashSeed(seed));
    let total = 0;
    let n = 0;
    for (let i = 0; i < 400; ++i) {
        for (const c of SR.drawStatCards(rng, baseStats, luck, 3)) { total += c.inc; n++; }
    }
    return total / n;
}
const lowLuckAvg = avgIncrease(0, 'luck-low');
const highLuckAvg = avgIncrease(100, 'luck-high');
assert(highLuckAvg > lowLuckAvg + 0.05, 'luck increases card quality');
const sampleCards = SR.drawStatCards(SR.createRng(777), baseStats, 10, 3);
assert(sampleCards.length === 3, '3 cards per level');
assert(new Set(sampleCards.map(function (c) { return c.statKey; })).size === 3, 'distinct attribute cards');
for (const c of sampleCards) {
    assert(C.cards.statKeys.indexOf(c.statKey) >= 0 && c.inc >= 0.10 && c.inc <= 0.50,
        'stat-only card with 10-50% increase');
    assert(c.statKey === 'attackIntervalMult' ? (c.after < c.before && c.after >= C.stats.attackIntervalMultMin)
        : c.after > c.before, 'card improves attribute');
}

// 3b. 攻击范围卡爆率降低 + 减小攻击间隔卡 + 等级提升最大生命
let rangeCount = 0;
let intervalCount = 0;
let totalCards = 0;
const rateRng = SR.createRng(SR.hashSeed('card-rate-check'));
for (let i = 0; i < 500; ++i) {
    for (const c of SR.drawStatCards(rateRng, baseStats, 10, 3)) {
        totalCards++;
        if (c.statKey === 'attackRange') rangeCount++;
        if (c.statKey === 'attackIntervalMult') intervalCount++;
    }
}
assert(rangeCount / totalCards < 0.05, 'attack range card chance reduced');
assert(intervalCount > 0, 'attack interval reduction card exists');
const intervalGame = new SR.Game({ seed: 'interval', characterId: 'reginald', themeId: 'hall' });
const baseInterval = intervalGame.attackInterval();
intervalGame.stats.attackIntervalMult = 0.8;
assert(intervalGame.attackInterval() < baseInterval, 'attack interval card shortens attack interval');
const hpGame = new SR.Game({ seed: 'hp-grow', characterId: 'reginald', themeId: 'hall' });
const hpBefore = hpGame.player.maxHp;
hpGame.gainXp(hpGame.player.nextXp);
assert(hpGame.player.level === 2 && hpGame.player.maxHp > hpBefore && hpGame.player.hp > hpBefore,
    'max hp grows with level');
assert(C.enemies.archer.speed < C.enemies.slime.speed, 'ranged monsters are slower than melee');

// 3c. 磁铁属性卡：默认不自动吸附，选卡后 15 秒吸附并按期失效
const magGame = new SR.Game({ seed: 'magnet', characterId: 'reginald', themeId: 'hall' });
assert(C.stats.magnetDuration === 15 && magGame.stats.magnet === 0 &&
    C.player.pickupRadius <= 45, 'no default magnet and 15s card duration configured');
const xpBeforeMagnet = magGame.player.xp;
magGame.pickups.push({ x: magGame.player.x + 300, y: magGame.player.y, xp: 12, radius: 7 });
for (let i = 0; i < 4; ++i) magGame.updatePickups(0.05);
assert(magGame.pickups.length === 1 && magGame.player.xp === xpBeforeMagnet,
    'distant xp orb stays on ground without magnet');
// 默认小范围吸收：85px 内温和牵引并拾取，超出范围不吸附（远小于磁铁卡全屏吸附）
assert(C.player.xpAbsorbRadius >= 60 && C.player.xpAbsorbRadius <= 100 &&
    C.player.xpAbsorbRadius < C.stats.magnetBaseRadius * 0.25,
    'small default xp absorb radius, far below magnet card range');
const absorb = new SR.Game({ seed: 'xp-absorb', characterId: 'reginald', themeId: 'hall' });
absorb.pickups.push({ x: absorb.player.x + C.player.xpAbsorbRadius - 12,
    y: absorb.player.y, xp: 12, radius: 7 });
absorb.pickups.push({ x: absorb.player.x + C.player.xpAbsorbRadius + 60,
    y: absorb.player.y, xp: 12, radius: 7 });
const absorbXp = absorb.player.xp;
for (let i = 0; i < 30; ++i) absorb.updatePickups(0.05);
assert(absorb.player.xp === absorbXp + 12 && absorb.pickups.length === 1,
    'nearby xp orb is absorbed by default small range while farther orb stays');
const magCards = SR.drawStatCards(SR.createRng(555), Object.assign({}, baseStats, { magnet: 0 }), 10, 12);
assert(magCards.some(function (c) { return c.statKey === 'magnet' && c.after === 15; }),
    'magnet is included in the attribute card pool');
assert(SR.formatStat('magnet', 15) === '15s' && SR.formatStatDelta('magnet', 15) === '+15s',
    'magnet card formats duration');
magGame.phase = 'upgrade';
magGame.upgradeChoices = [{ statKey: 'magnet', statName: '磁铁', after: 15, delta: 15,
    inc: 0.25, tier: C.cards.tiers[0] }];
magGame.chooseUpgrade(0);
assert(Math.abs(magGame.stats.magnet - 15) < 1e-6 &&
    magGame.magnetRadius > C.stats.magnetBaseRadius, 'magnet card activates 15s with scaled radius');
for (let i = 0; i < 20; ++i) magGame.updatePickups(0.05);
assert(magGame.player.xp > xpBeforeMagnet && magGame.pickups.length === 0,
    'magnet vacuums distant xp orb');
magGame.updateMagnet(15.1);
assert(magGame.stats.magnet === 0 && magGame.magnetRadius === 0, 'magnet expires after 15 seconds');

// 4. 四名角色、天赋与远程 / 近战两种攻击类型
assert(C.characters.length === 4, '4 characters');
assert(C.characters.map(function (c) { return c.id; }).join(',') ===
    'reginald,ludwig,sun_mage,moon_mage', 'character lineup');
assert(C.characters[0].talentStats.luck > 0 && !('magnetChance' in C.characters[0]),
    'Reginald luck talent with no default magnet');
assert(C.characters[1].armor > 0 && C.characters[1].talentStats.moveSpeed < 0, 'Ludwig armor/speed talent');
assert(C.characters[2].sunDamage > 0 && C.characters[2].weaponId === 'sun_pulse', 'Sun Mage talent/weapon');
assert(C.characters[3].moonDamage > 0 && C.characters[3].damageReduction > 0 &&
    C.characters[3].weaponId === 'crescent_boomerang', 'Moon Mage talent/weapon');
const modeGame = new SR.Game({ seed: 'mode', characterId: 'reginald', themeId: 'hall' });
assert(modeGame.weaponForMode() === 'astral_orb', 'signature ranged weapon');
modeGame.toggleAttackMode();
assert(modeGame.attackMode === 'melee' && modeGame.weaponForMode() === 'iron_slash', 'switch to melee weapon');
modeGame.toggleAttackMode();
assert(modeGame.attackMode === 'ranged' && modeGame.weaponForMode() === 'astral_orb', 'switch back to ranged spell');

// 5. 自动攻击周围怪物 + 怪物始终追击玩家 + 随时间缓慢成长 + 远程比例降低
assert(C.spawn.rangedRatio <= 0.08 && C.spawn.baseRate <= 0.9 && C.spawn.maxOnScreen <= 150,
    'reduced monster count and ranged ratio');
assert(C.spawn.minPlayerDistance >= 400 && C.player.dashCooldown === 4.0,
    'farther spawn distance and 4s dash cooldown');
assert(C.scaling.hpPerMinute >= 0.1 && C.scaling.speedPerMinute >= 0.04,
    'enemy total hp and speed grow over time');
const farSpawn = new SR.Game({ seed: 'far-spawn', characterId: 'reginald', themeId: 'hall' });
for (let i = 0; i < 40; ++i) {
    const e = farSpawn.spawnEnemyFromEdge('slime');
    if (e) assert(Math.hypot(e.x - farSpawn.player.x, e.y - farSpawn.player.y) >= C.spawn.minPlayerDistance,
        'spawn stays away from player');
}

// 5b. 近战自动攻击开关 + 手动朝向攻击
const manual = new SR.Game({ seed: 'manual-melee', characterId: 'ludwig',
    themeId: 'hall', attackMode: 'melee' });
assert(manual.autoAttack === true && !manual.manualMeleeMode(), 'melee auto attack on by default');
manual.toggleAutoAttack();
assert(manual.manualMeleeMode(), 'melee manual mode toggled off');
const right = manual.spawnEnemy('slime', { x: manual.player.x + 70, y: manual.player.y });
const left = manual.spawnEnemy('slime', { x: manual.player.x - 70, y: manual.player.y });
manual.input.aim = { x: manual.player.x + 220, y: manual.player.y };
assert(manual.manualAttack() === true, 'manual attack fires on left click');
assert(right.hp < right.maxHp && left.hp === left.maxHp, 'manual melee hits only the aimed direction');
manual.attackTimer = 0;
manual.input.aim = { x: manual.player.x - 220, y: manual.player.y };
assert(manual.manualAttack() === true && left.hp < left.maxHp, 'manual melee follows pointer direction');
manual.toggleAutoAttack();
assert(!manual.manualMeleeMode(), 'melee auto attack can be switched back on');
assert(C.scaling.hpPerMinute > 0 && C.scaling.speedPerMinute > 0 && C.scaling.damagePerMinute > 0,
    'enemy scaling over time');
const auto = new SR.Game({ seed: 'auto-attack', characterId: 'reginald', themeId: 'hall' });
auto.player.x = C.canvas.roomWidth / 2;
auto.player.y = C.canvas.roomHeight * 0.88; // 避开中央石阵
auto.spawnEnemy('slime', { x: auto.player.x + 120, y: auto.player.y });
for (let i = 0; i < 180; ++i) auto.update(1 / 60);
assert(auto.statsRuntime.damageDealt > 0, 'auto-attack damages nearby enemies without aiming');
const face = new SR.Game({ seed: 'facing-check', characterId: 'reginald', themeId: 'hall' });
for (let i = 0; i < 180; ++i) face.update(1 / 60);
assert(face.enemies.length > 0, 'enemies spawned');
for (const e of face.enemies) {
    const expected = Math.atan2(face.player.y - e.y, face.player.x - e.x);
    assert(Math.abs(e.facing - expected) < 1e-6, 'enemy always faces player');
}
const scaled = new SR.Game({ seed: 'scale', characterId: 'reginald', themeId: 'hall' });
const s0 = scaled.timeScale();
scaled.runTime = 300;
const s5 = scaled.timeScale();
assert(s5.hp > s0.hp && s5.speed > s0.speed && s5.damage > s0.damage, 'slow time scaling');

// 6. 升级节奏不打断游戏 + 悬浮窗手动领取 + 里程碑
assert(SR.xpForLevel(1) >= 60 && SR.xpForLevel(5) >= SR.xpForLevel(1) * 3,
    'slower XP curve avoids card pop every few seconds');
const pace = new SR.Game({ seed: 'pace-check', characterId: 'reginald', themeId: 'hall' });
for (let i = 0; i < 60 * 5; ++i) pace.update(1 / 60);
assert(pace.player.level === 1 && pace.pendingChoices.length === 0, 'no forced card popup within first 5s');

const mile = new SR.Game({ seed: 'milestones', characterId: 'reginald', themeId: 'hall' });
const phases = [];
for (let lv = 1; lv < 21; ++lv) {
    mile.gainXp(mile.player.nextXp);
    assert(mile.phase === 'playing' && mile.pendingChoices.length > 0,
        'level-up queues floating choice without interrupting play');
    let guard = 0;
    while (mile.openPendingChoice() && guard++ < 10) {
        phases.push(mile.phase);
        if (mile.phase === 'upgrade') mile.chooseUpgrade(0);
        else if (mile.phase === 'element') mile.chooseElement(0);
        else if (mile.phase === 'fusion') mile.chooseFusion(0);
        assert(mile.phase === 'playing', 'choice closes back to uninterrupted play');
    }
}
assert(mile.player.level >= 21 && mile.spellLevel >= 21, 'levels and spell level advance');
assert(phases.filter(function (p) { return p === 'element'; }).length === 2, 'element chosen exactly at 3 and 10');
assert(phases.filter(function (p) { return p === 'fusion'; }).length === 2, 'fusion chosen exactly at 6 and 12');
assert(mile.elements.length === 2 && mile.fusions.length === 2, 'two elements and two fusions');
assert(mile.contract === true, 'single-spell contract unlocked at spell level 20');
assert(C.elements.choiceLevels.join(',') === '3,10' && C.fusion.levels.join(',') === '6,12',
    'milestone levels from config');
assert(SR.xpForLevel(10) > SR.xpForLevel(1), 'XP requirement grows with level');
assert(C.spells === undefined && C.upgrades === undefined, 'elements decoupled from cards');

// 7. 任务替代随机事件，完成给额外一次抽卡；特效区域区分 Boss / 任务
const qg = new SR.Game({ seed: 'quest-check', characterId: 'reginald', themeId: 'hall' });
qg.enterRoom('quest');
assert(qg.zone && qg.zone.type === 'quest' && !!qg.quest, 'quest zone and active task');
qg.setupQuest(C.quests.find(function (q) { return q.id === 'braziers'; }));
assert(qg.props.braziers.length === qg.quest.def.target, 'brazier minigame spawned');
for (const b of qg.props.braziers) {
    qg.player.x = b.x; qg.player.y = b.y; qg.updatePickups(0.016);
}
qg.updateQuest(0.016);
assert(qg.props.braziers.every(function (b) { return b.lit; }), 'braziers lit by walking near');
assert(qg.statsRuntime.questsCompleted === 1 && qg.phase === 'playing' &&
    qg.pendingChoices.some(function (c) { return c.type === 'upgrade' && c.context === 'quest'; }),
    'quest completion queues extra card choice without interrupting play');
assert(qg.openPendingChoice() && qg.phase === 'upgrade' && qg.upgradeContext === 'quest',
    'clicking floating window opens extra card choice');
qg.chooseUpgrade(0);
assert(qg.phase === 'playing', 'extra card choice resumes play');

// 8. 局内增益：遗物宝箱、临时卷轴、推光球小游戏
const bg = new SR.Game({ seed: 'bonus-check', characterId: 'reginald', themeId: 'hall' });
bg.props.chest = { x: bg.player.x, y: bg.player.y, radius: 24, opened: false };
bg.updatePickups(0.016);
assert(bg.relics.length === 1 && bg.props.chest === null, 'relic dropped from chest and chest disappears');
bg.props.scroll = { x: bg.player.x, y: bg.player.y, radius: 18, taken: false };
bg.updatePickups(0.016);
assert(bg.scrolls.length === 1 && bg.props.scroll.taken, 'scroll gives temporary buff');
bg.setupQuest(C.quests.find(function (q) { return q.id === 'orb'; }));
bg.props.orb.x = bg.props.orbGoal.x + 10;
bg.props.orb.y = bg.props.orbGoal.y;
bg.updatePickups(0.016);
assert(bg.props.orbGoal.reached === true, 'push-orb minigame completes');

// 8b. 宝箱拾取后消失，冷却后重新刷新
const chestGame = new SR.Game({ seed: 'chest-check', characterId: 'reginald', themeId: 'hall' });
assert(!!chestGame.props.chest, 'chest spawns at room start');
chestGame.player.x = chestGame.props.chest.x;
chestGame.player.y = chestGame.props.chest.y;
chestGame.updatePickups(0.016);
assert(chestGame.props.chest === null && chestGame.chestRespawn === C.bonuses.chestRespawn &&
    chestGame.relics.length === 1, 'chest disappears after pickup and starts respawn cooldown');
chestGame.updateProps(C.bonuses.chestRespawn + 0.1);
assert(!!chestGame.props.chest && chestGame.chestRespawn === 0, 'chest respawns after cooldown');

// 8c. 三关卡三首领：3 / 8 / 14 分钟非首领战时间触发；首领战时长不计入下一次倒计时
assert(C.dungeon.mapOrder.length === 5, 'five selectable maps');
for (let i = 1; i < C.dungeon.mapOrder.length; ++i) {
    assert(C.dungeon.themes[C.dungeon.mapOrder[i]].difficulty >
        C.dungeon.themes[C.dungeon.mapOrder[i - 1]].difficulty, 'map difficulty increases');
}
assert(C.progression.stages === 3 && C.progression.bossTimes.join(',') === '180,480,840',
    '3 timed bosses at 3 / 8 / 14 minutes of player game time');
assert(C.progression.stageDifficulty[0] < C.progression.stageDifficulty[1] &&
    C.progression.stageDifficulty[1] < C.progression.stageDifficulty[2],
    '3 stages with increasing monster difficulty');
const flow = new SR.Game({ seed: 'timeline-flow', characterId: 'reginald', themeId: 'hall' });
assert(flow.stage === 'waves' && flow.stageClock === 0 && flow.nextBossAt === 180,
    'run starts on wave 1 with first boss at 3 minutes');
flow.stageClock = 180;
flow.player.hp = flow.player.maxHp = 100000;
flow.update(1 / 60);
assert(!!flow.boss && flow.stage === 'boss' && flow.phase === 'playing',
    'boss spawns when stageClock reaches 3 minutes');
const clockAtBoss = flow.stageClock;
const nextAtBoss = flow.nextBossAt;
for (let i = 0; i < 600; ++i) flow.update(1 / 60);
assert(Math.abs(flow.stageClock - clockAtBoss) < 1e-6 && flow.nextBossAt === nextAtBoss &&
    Math.abs(flow.bossTime - 10) < 0.05, 'boss fight time is excluded from next boss countdown');
flow.boss.hp = 0;
flow.finishBoss();
flow.stats.baseDamage = 233;
flow.spellLevel = 7;
flow.elements.push('fire');
flow.fusions.push('overload');
flow.relics.push(C.bonuses.relics[0]);
flow.cards.push({ statKey: 'baseDamage', delta: 133, tier: C.cards.tiers[0] });
assert(flow.phase === 'boss_clear' && flow.clearedBosses === 1 && flow.nextBossAt === 480,
    'boss 1 defeat offers end/next-stage and schedules boss 2 at 8 min non-boss time');
const runTimeBeforeNext = flow.runTime;
const scaleBeforeNext = flow.timeScale().hp;
flow.player.hp = 30;
flow.nextStage();
assert(flow.phase === 'playing' && flow.stageIndex === 1 && flow.stats.baseDamage === 233 &&
    flow.spellLevel === 7 && flow.elements[0] === 'fire' && flow.fusions[0] === 'overload' &&
    flow.relics.length === 1 && flow.player.hp > 30, 'next stage keeps character attributes and heals');
assert(flow.runTime === runTimeBeforeNext && flow.timeScale().hp >= scaleBeforeNext &&
    flow.mapDifficulty() > 1.0, 'monster growth and stage difficulty are preserved');
flow.stageClock = 480;
flow.checkBossSchedule();
assert(!!flow.boss && flow.usedBossIds.length === 2, 'boss 2 spawns at 8 min with a new boss');
flow.boss.hp = 0;
flow.finishBoss();
assert(flow.phase === 'boss_clear' && flow.clearedBosses === 2 && flow.nextBossAt === 840,
    'boss 2 defeat schedules boss 3 at 14 min non-boss time');
flow.nextStage();
assert(flow.stageIndex === 2 &&
    flow.mapDifficulty() > C.progression.stageDifficulty[1] * C.dungeon.themes.hall.difficulty,
    'stage 3 difficulty increases further');
flow.stageClock = 840;
flow.checkBossSchedule();
assert(!!flow.boss && flow.usedBossIds.length === 3, 'boss 3 spawns at 14 min');
flow.boss.hp = 0;
flow.finishBoss();
assert(flow.phase === 'victory_choice' && flow.clearedBosses === 3,
    'defeating all 3 bosses opens endless or settlement choice');
flow.continueEndless();
assert(flow.endlessMode === true && flow.endlessCycle === 1 && flow.phase === 'playing' &&
    flow.nextBossAt > flow.stageClock, 'endless mode schedules a later non-repeating boss');

// 8d. Boss 领域内角色承伤，离开领域立即停止
assert(C.boss.zoneDamage > 0 && C.boss.zoneDamageInterval > 0, 'boss zone damage configured');
const zone = new SR.Game({ seed: 'zone-dmg', characterId: 'reginald', themeId: 'hall' });
zone.startBoss();
zone.player.x = zone.zone.x;
zone.player.y = zone.zone.y;
zone.player.hp = zone.player.maxHp;
zone.player.invuln = 0;
zone.zoneDamageTimer = 0;
const hpInZone = zone.player.hp;
zone.updateBossZone(0.05);
assert(zone.inBossZone && zone.player.hp < hpInZone &&
    zone.statsRuntime.sources['承伤 · BOSS 领域灼烧'] > 0, 'player takes damage inside big boss zone');
const hpTicking = zone.player.hp;
zone.player.invuln = 0;
zone.updateBossZone(C.boss.zoneDamageInterval + 0.02);
assert(zone.player.hp < hpTicking, 'boss zone damage ticks on interval');
zone.player.x = 60;
zone.player.y = 60;
zone.zoneDamageTimer = 0;
const hpOutside = zone.player.hp;
for (let i = 0; i < 10; ++i) zone.updateBossZone(C.boss.zoneDamageInterval + 0.02);
assert(!zone.inBossZone && zone.player.hp === hpOutside, 'leaving boss zone stops damage');

// 8e. 键盘映射回归检查（WASD / 方向键 / Esc 与 P 暂停 / 数字键）
const uiSrc = fs.readFileSync(path.join(src, 'ui.js'), 'utf8');
const engineSrc = fs.readFileSync(path.join(src, 'engine.js'), 'utf8');
assert(/KeyW[\s\S]*?g\.input\.up/.test(uiSrc) && /KeyS[\s\S]*?g\.input\.down/.test(uiSrc) &&
    /KeyA[\s\S]*?g\.input\.left/.test(uiSrc) && /KeyD[\s\S]*?g\.input\.right/.test(uiSrc),
    'WASD keyboard mapping uses physical key codes');
assert(/code === 'Escape'[\s\S]*?togglePause\(\)/.test(uiSrc) &&
    /code === 'KeyP'[\s\S]*?togglePause\(\)/.test(uiSrc), 'Escape/P pause key bindings');
assert(/Digit\(\[1-4\]\)/.test(uiSrc) && /KeyF/.test(uiSrc) && /Tab/.test(uiSrc) &&
    /KeyC/.test(uiSrc) && /KeyE/.test(uiSrc) && /KeyM/.test(uiSrc),
    'shortcut keys F / Tab / C / E / M / 1-4 bound');
assert(/boss_clear/.test(uiSrc) && /nextStage\(\)/.test(uiSrc) && /victory_choice/.test(uiSrc),
    'boss clear and victory choice keyboard/button flows bound');

// 8f. 十首领池、至少六种随机攻击方式、同局不重复
assert(C.boss.roster.length === 10 && C.boss.patterns.length >= 6, '10 bosses and 6+ attack patterns');
const patternSet = new Set();
for (const t of C.boss.roster) {
    assert(t.attacks.length >= 4, 'each boss has 4+ attack patterns');
    for (const p of t.attacks) patternSet.add(p);
}
assert(patternSet.size >= 6, '6+ distinct attack patterns used by the roster');
const roster = new SR.Game({ seed: 'roster-check', characterId: 'reginald', themeId: 'hall' });
const seenBosses = [];
for (let i = 0; i < 10; ++i) {
    const t = roster.pickBossTemplate();
    assert(!!t && seenBosses.indexOf(t.id) < 0, 'boss never repeats within a run');
    seenBosses.push(t.id);
}
assert(roster.pickBossTemplate() === null, 'pool exhausted after all 10 bosses appear');
const patGame = new SR.Game({ seed: 'patterns-check', characterId: 'reginald', themeId: 'hall' });
patGame.startBoss();
const usedPatterns = new Set();
for (let i = 0; i < 40; ++i) {
    patGame.bossAttack(patGame.boss);
    usedPatterns.add(patGame.boss.pattern);
}
assert(usedPatterns.size >= 4, 'boss randomly alternates multiple attack patterns');
patGame.boss.enraged = true;
patGame.updateBoss(0.05);
assert(Number.isFinite(patGame.boss.attackTimer), 'boss enrage attack speed multiplier is finite');

// 8g. 角色专属流派互斥卡与对应攻击流派
assert(Object.keys(C.signatureCards).length === 4, 'all 4 characters have signature build cards');
const sig = new SR.Game({ seed: 'signature', characterId: 'reginald', themeId: 'hall' });
assert(sig.signatureChoice === null, 'no signature chosen initially');
let sigPicked = false;
for (let i = 0; i < 30; ++i) {
    sig.openUpgradeChoices();
    assert(sig.upgradeChoices.length === 3, '3 cards per upgrade');
    const hasSig = sig.upgradeChoices.filter(function (c) { return c.kind === 'signature'; });
    if (hasSig.length) {
        assert(hasSig.length === 1, 'only one signature branch offered at a time');
        sig.chooseUpgrade(sig.upgradeChoices.indexOf(hasSig[0]));
        sigPicked = true;
        break;
    }
    sig.chooseUpgrade(0);
}
assert(sigPicked && !!sig.signatureChoice, 'signature branch can be selected');
for (let i = 0; i < 30; ++i) {
    sig.openUpgradeChoices();
    assert(!sig.upgradeChoices.some(function (c) { return c.kind === 'signature'; }),
        'after choosing one branch the other never refreshes');
    sig.phase = 'playing';
}
const meteorGame = new SR.Game({ seed: 'meteor', characterId: 'reginald', themeId: 'hall' });
meteorGame.player.x = C.canvas.roomWidth / 2;
meteorGame.player.y = C.canvas.roomHeight * 0.88;
const dummy = meteorGame.spawnEnemy('slime', { x: meteorGame.player.x + 100, y: meteorGame.player.y });
meteorGame.fireWeapon('astral_orb', dummy);
assert(meteorGame.meteors.length > 0 && meteorGame.projectiles.length === 0,
    'astral mage summons falling meteors above enemies instead of projectile barrage');
assert(Math.abs(meteorGame.meteors[0].y - (dummy.y - 340)) < 1e-6 &&
    meteorGame.meteors[0].tx === dummy.x && meteorGame.meteors[0].ty === dummy.y,
    'meteor spawns above target and targets enemy position');
const hpBeforeMeteor = dummy.hp;
for (let i = 0; i < 60; ++i) meteorGame.updateMeteors(1 / 60);
assert(dummy.hp < hpBeforeMeteor, 'falling meteor damages enemy on impact');
const sunSig = new SR.Game({ seed: 'sun-sig', characterId: 'sun_mage', themeId: 'hall' });
sunSig.signatureChoice = 'sun_field';
sunSig.fireWeapon('sun_pulse', { x: sunSig.player.x + 40, y: sunSig.player.y });
assert(sunSig.hazards.some(function (h) { return h.type === 'sun_field'; }),
    'sun field build leaves burning ground');
const moonSig = new SR.Game({ seed: 'moon-sig', characterId: 'moon_mage', themeId: 'hall' });
moonSig.signatureChoice = 'moon_frost';
moonSig.fireWeapon('crescent_boomerang', { x: moonSig.player.x + 80, y: moonSig.player.y });
assert(moonSig.projectiles.length === 1 && moonSig.projectiles[0].moonFrost &&
    moonSig.projectiles[0].pierce >= 6, 'moon frost build boosts pierce and applies frost/corrosion');
const swordSig = new SR.Game({ seed: 'sword-sig', characterId: 'ludwig', themeId: 'hall',
    attackMode: 'melee' });
swordSig.signatureChoice = 'greatsword_shock';
swordSig.swingCount = 2;
swordSig.fireWeapon('arcane_greatsword', { x: swordSig.player.x + 30, y: swordSig.player.y });
assert(swordSig.hazards.some(function (h) { return h.friendly && h.type === 'shockwave'; }),
    'greatsword shock build emits shockwave');

// 8h. 元素三选且排除已选元素
const elGame = new SR.Game({ seed: 'elements', characterId: 'reginald', themeId: 'hall' });
elGame.openElementChoices();
assert(elGame.elementChoices.length === 3, 'element choice refreshes exactly 3 cards');
const firstEl = elGame.elementChoices[0].id;
elGame.chooseElement(0);
elGame.openElementChoices();
assert(elGame.elementChoices.length === 3 &&
    elGame.elementChoices.every(function (e) { return e.id !== firstEl; }),
    'already chosen element never appears on second choice');

// 9. 帧循环、扩大地图、多岩石障碍、死亡归零与同种子可复现
assert(C.canvas.roomWidth >= 2200 && C.canvas.roomHeight >= 1400, 'expanded rectangular hall');
for (let s = 1; s <= 8; ++s) {
    const room = new SR.Game({ seed: 'rocks-' + s, characterId: 'reginald',
        themeId: C.dungeon.mapOrder[s % C.dungeon.mapOrder.length] });
    assert(room.obstacles.length >= 8, 'multiple scattered rock obstacles per room');
}
const loop = new SR.Game({ seed: 'loop-check', characterId: 'ludwig', themeId: 'corridor', attackMode: 'melee' });
for (let i = 0; i < 1200; ++i) {
    loop.input.right = (i % 120) < 60;
    loop.input.left = !loop.input.right;
    loop.update(1 / 60);
    assert(Number.isFinite(loop.player.x) && Number.isFinite(loop.player.y), 'player coordinates finite');
    assert(Number.isFinite(loop.spawnRate()) && loop.enemies.length <= C.spawn.maxOnScreen, 'spawn finite and capped');
}
const fresh = new SR.Game({ seed: 'another-run', characterId: 'ludwig', themeId: 'corridor', attackMode: 'melee' });
assert(JSON.stringify(loop.stats) === JSON.stringify(fresh.stats), 'no meta progression between runs');
assert(fresh.player.level === 1 && fresh.spellLevel === 1 && fresh.elements.length === 0 &&
    fresh.fusions.length === 0 && fresh.relics.length === 0, 'fresh run resets all build state');
function traceRun(seed) {
    const g = new SR.Game({ seed: seed, characterId: 'moon_mage', themeId: 'hall' });
    const trace = [g.roomType];
    let steps = 0;
    while (steps++ < 4000 && g.phase !== 'result') {
        if (g.phase === 'playing') {
            g.player.hp = g.player.maxHp;
            if (g.pendingChoices.length) {
                g.openPendingChoice();
                if (g.phase === 'upgrade') g.chooseUpgrade(0);
                else if (g.phase === 'element') g.chooseElement(0);
                else if (g.phase === 'fusion') g.chooseFusion(0);
            }
            g.update(1 / 30);
        }
        else if (g.phase === 'upgrade') g.chooseUpgrade(0);
        else if (g.phase === 'element') g.chooseElement(0);
        else if (g.phase === 'fusion') g.chooseFusion(0);
        else if (g.phase === 'boss_clear') g.nextStage();
        else if (g.phase === 'victory_choice') break;
        if (g.roomType !== trace[trace.length - 1]) trace.push(g.roomType);
    }
    return { trace: trace, boss: g.statsRuntime.bossType, seed: g.seedText };
}
assert(JSON.stringify(traceRun('seed-alpha')) === JSON.stringify(traceRun('seed-alpha')),
    'same seed reproduces rooms and boss');
assert(JSON.stringify(traceRun('seed-alpha')) !== JSON.stringify(traceRun('seed-beta')),
    'different seed changes run');
assert(!!SR.Sprites.drawPlayer && !!SR.Sprites.drawEnemy && !!SR.Sprites.drawBoss &&
    !!SR.Sprites.drawProp && !!SR.Sprites.drawElementGlyph, 'anime sprite models and element glyphs present');

// 9b. 手机端适配：动态视口、摇杆向量、全屏与触控功能键（桌面隐藏）
SR.setViewport(844, 390);
assert(SR.viewport().w === 844 && SR.viewport().h === 390,
    'dynamic viewport resizes for mobile fullscreen');
const mobileCam = new SR.Game({ seed: 'mobile-cam', characterId: 'reginald', themeId: 'hall' });
const cam = SR.cameraFor(mobileCam);
assert(cam.x >= 0 && cam.y >= 0 && cam.x <= C.canvas.roomWidth - 844 &&
    cam.y <= C.canvas.roomHeight - 390, 'camera clamps to dynamic viewport');
SR.setViewport(C.canvas.viewWidth, C.canvas.viewHeight);
const stickGame = new SR.Game({ seed: 'joystick', characterId: 'reginald', themeId: 'hall' });
stickGame.input.stickX = 1;
const sx0 = stickGame.player.x;
stickGame.updatePlayer(0.1);
assert(stickGame.player.x > sx0 + 10, 'virtual joystick vector moves player');
const htmlSrc = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cssSrc = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8');
assert(/id="joystick"/.test(htmlSrc) && /id="fullscreenBtn"/.test(htmlSrc) &&
    /id="touchDashBtn"/.test(htmlSrc) && /id="touchModeBtn"/.test(htmlSrc) &&
    /id="touchAutoBtn"/.test(htmlSrc) && /id="touchPanelBtn"/.test(htmlSrc) &&
    /id="touchPauseBtn"/.test(htmlSrc), 'mobile joystick, fullscreen and action buttons present');
assert(/\.touch-only, \.touch-controls \{ display: none; \}/.test(cssSrc) &&
    /\.mobile-ui \.touch-controls \{ display: block/.test(cssSrc),
    'touch controls hidden on desktop and shown only in mobile-ui');
assert(/requestFullscreen/.test(uiSrc) && /pointer: coarse/.test(uiSrc) &&
    /syncViewport/.test(uiSrc) && /stickX/.test(uiSrc),
    'fullscreen toggle, touch detection and viewport sync implemented in UI');
assert(/lockLandscape/.test(uiSrc) && /screen\.orientation/.test(uiSrc) &&
    /landscape-mode/.test(uiSrc) && /↻ 横屏/.test(htmlSrc),
    'fullscreen button switches to landscape (native lock + software rotation fallback)');
assert(/\.mobile-ui\.landscape-mode #game/.test(cssSrc) && /rotate\(90deg\)/.test(cssSrc) &&
    /translate\(-50%, -50%\) rotate\(90deg\)/.test(cssSrc),
    'software landscape rotation CSS present');
assert(/maxTouchPoints/.test(uiSrc) && /landscapeRequested/.test(uiSrc) &&
    /setTimeout\(/.test(uiSrc), 'touch detection and silent-fullscreen fallback hardened');
assert(/id="landscapeExitBtn"/.test(htmlSrc) &&
    /bind\('landscapeExitBtn', \(\) => this\.exitFullscreen\(\)\)/.test(uiSrc) &&
    /\.mobile-ui\.landscape-mode #landscapeExitBtn/.test(cssSrc) &&
    /100dvh/.test(cssSrc) && /100dvw/.test(cssSrc) &&
    /name="screen-orientation" content="landscape"/.test(htmlSrc) &&
    /p\.then\(\(\) => \{[\s\S]*?lockLandscape\(\)/.test(uiSrc) &&
    /setTimeout\(\(\) => \{\s*if \(this\.landscapeRequested\) ensureLandscape\(\);\s*\}, 360\)/.test(uiSrc),
    'landscape reliably falls back even when native fullscreen succeeds without orientation lock, with fixed exit button and dvh/dvw sizing');
assert(/id="hudHandle"/.test(htmlSrc) && /\.mobile-ui\.hud-collapsed \.hud-top/.test(cssSrc) &&
    /translateY\(-108%\)/.test(cssSrc) && /\.mobile-ui\.hud-collapsed \.hud-handle/.test(cssSrc) &&
    /setHudCollapsed/.test(uiSrc) && /bindHudGesture/.test(uiSrc) &&
    /rotated\(\) \? \(start\.x - x\)/.test(uiSrc) &&
    /this\.setHudCollapsed\(true\)/.test(uiSrc) && /this\.setHudCollapsed\(false\)/.test(uiSrc),
    'landscape HUD collapses on swipe up and reappears on swipe down or handle tap');
assert(/touch-action: none/.test(cssSrc) && /overscroll-behavior: none/.test(cssSrc) &&
    /pointermove/.test(uiSrc) && /touchmove/.test(uiSrc) && /passive: false/.test(uiSrc) &&
    /start\.handled = true/.test(uiSrc) && /nearEdge/.test(uiSrc) &&
    /\.mobile-ui\.is-fullscreen #hudHandle/.test(cssSrc),
    'HUD gesture uses pointer+touch dual channel with touch-action none, edge zone and live threshold');
assert(/top: calc\(max\(8px, env\(safe-area-inset-top\)\) \+ 50px\);\s*right: max\(8px, env\(safe-area-inset-right\)\)/.test(cssSrc) &&
    /⌃ 隐藏面板/.test(uiSrc) && /⌄ 展开面板/.test(uiSrc) &&
    !/下滑展开面板/.test(uiSrc) && !/上滑隐藏面板/.test(uiSrc),
    'exit button moved to top-right clear of joystick and HUD toggle labeled as click');

// 9c. 程序化场景音乐与美术打磨契约
const audioSandbox = { SR: {} };
// eslint-disable-next-line no-new-func
new Function('window', fs.readFileSync(path.join(src, 'audio.js'), 'utf8'))(audioSandbox);
const music = audioSandbox.SR.SFX;
assert(music && typeof music.startMusic === 'function' &&
    typeof music.setMusicMode === 'function' && typeof music.stopMusic === 'function',
    'procedural BGM controls exposed');
for (const key of ['hit', 'crit', 'hurt', 'pickup', 'heal', 'magnet', 'meteor', 'card',
    'levelup', 'dash', 'reaction', 'portal', 'bossSpawn', 'shieldBreak', 'boss', 'death', 'victory']) {
    assert(typeof music[key] === 'function', 'sfx present: ' + key);
}
music.setMusicMode('boss'); // 未启动调度器时只切换场景，不提前创建 AudioContext
assert(/syncMusic/.test(uiSrc) && /startMusic\('battle'\)/.test(uiSrc) &&
    /setMusicMode\('menu'\)/.test(uiSrc), 'UI switches BGM mode by screen and boss state');
assert(/bossSpawn/.test(engineSrc) && /meteor\(\)/.test(engineSrc) &&
    /shieldBreak/.test(engineSrc), 'engine triggers boss/meteor/shield-break SFX');
const rendererSrc = fs.readFileSync(path.join(src, 'renderer.js'), 'utf8');
const spritesSrc = fs.readFileSync(path.join(src, 'sprites.js'), 'utf8');
assert(/drawAmbient/.test(rendererSrc) && /this\.ambient/.test(rendererSrc) &&
    /lineDashOffset/.test(rendererSrc), 'themed ambient particles and animated effects rendered');
assert(/phase2/.test(spritesSrc) && /enraged/.test(spritesSrc) &&
    /b\.shield > 0/.test(spritesSrc), 'boss phase/enrage aura and shield visual present');

// 9d. 设定与数值口径清理：无 demoScale / 死配置，吸血双上限一致，精英词缀全实现
assert(C.demoScale === undefined && C.boss.enrageTime === 99,
    'demoScale removed and enrageTime fixed at 99s');
assert(C.stats.lifestealCap === 0.20 && C.stats.lifestealSingleCap === 0.05 &&
    C.stats.lifestealCardBudget === 0.20, 'lifesteal ratio cap and cumulative heal budget both 20%');
assert(C.dungeon.floors === undefined && C.dungeon.wavesPerPhase === undefined &&
    C.dungeon.portalCount === undefined && C.dungeon.roomsPerMap === 2,
    'dead dungeon config removed while roomsPerMap kept');
assert(C.enemies.affixes.join(',') === '迅捷,硬壳,分裂,光环', 'four elite affixes retained');
const affGame = new SR.Game({ seed: 'affix-check', characterId: 'reginald', themeId: 'hall' });
affGame.enemies = [];
affGame.player.x = 300; affGame.player.y = 300;
const swift = affGame.spawnEnemy('slime', { x: 1200, y: 800 }, true, '迅捷');
const shell = affGame.spawnEnemy('slime', { x: 1200, y: 800 }, true, '硬壳');
const aura = affGame.spawnEnemy('slime', { x: 1200, y: 800 }, true, '光环');
const near = affGame.spawnEnemy('slime', { x: 1320, y: 800 }, false);
const far = affGame.spawnEnemy('slime', { x: 420, y: 420 }, false);
assert(Math.abs(swift.speed / shell.speed - C.enemies.elite.swiftSpeedMult) < 1e-6,
    'swift affix multiplies elite move speed by 1.4');
assert(shell.shield > 0 && swift.shield === 0 && aura.shield === 0,
    'hard-shell affix grants shield only to its own elite');
const nearX = near.x, nearY = near.y, farX = far.x, farY = far.y;
affGame.updateEnemies(0.2);
assert(Math.hypot(near.x - nearX, near.y - nearY) >
    Math.hypot(far.x - farX, far.y - farY) * 1.1,
    'aura affix boosts nearby enemy move speed by 20%');
assert(typeof SR.Sprites.glyphSVG === 'function' &&
    Object.keys(C.elements.icons).every(function (k) { return C.elements.icons[k].indexOf('<svg') === 0; }) &&
    C.fusion.options.every(function (f) { return f.icon.indexOf('<svg') === 0; }),
    'element and fusion icons are self-drawn SVG vectors');

// 9e. 可玩性改进：元素反应连击 / Boss 招式预警 / 闪避穿怪 / 诅咒宝箱 / 暂停快照
assert(C.elements.comboWindow === 3.5 && C.elements.comboFlash === 0.25 &&
    C.boss.telegraphTime === 0.65, 'combo window, edge flash and boss telegraph time configured');
const rx = new SR.Game({ seed: 'reaction-combo', characterId: 'reginald', themeId: 'hall' });
const rxTarget = rx.spawnEnemy('slime', { x: rx.player.x + 120, y: rx.player.y });
rx.runTime = 10;
rxTarget.status.reactionCD = 0;
rx.triggerReaction('fire', 'lightning', rxTarget);
assert(rx.reactionCombo === 1 && rx.reactionComboTimer === C.elements.comboWindow &&
    rx.reactionFlash === C.elements.comboFlash && rx.statsRuntime.maxReactionCombo === 1 &&
    rx.floats.some(function (f) { return f.text.indexOf('反应 ×1 · 过载') >= 0; }),
    'non-conflict reaction increments combo with float, edge flash and max record');
rxTarget.status.reactionCD = 0;
rx.triggerReaction('fire', 'ice', rxTarget);
assert(rx.statsRuntime.conflicts === 1 && rx.reactionCombo === 1,
    'fire+ice conflict does not count toward combo');
rx.updateEffects(SR.Game.REACTION_COMBO_CD + 0.02); // 模拟两次独立操作间经过连击冷却
rxTarget.status.reactionCD = 0;
rx.triggerReaction('ice', 'lightning', rxTarget);
assert(rx.reactionCombo === 2 && rx.statsRuntime.maxReactionCombo === 2,
    'combo grows to 2 and records max');
for (let i = 0; i < 80; ++i) rx.update(0.05); // 4 秒，update 单帧上限 0.05
assert(rx.reactionCombo === 0 && rx.reactionFlash === 0 && rx.statsRuntime.maxReactionCombo === 2,
    'combo resets after 3.5s without reaction while max is kept');

const tg = new SR.Game({ seed: 'boss-telegraph', characterId: 'reginald', themeId: 'hall' });
tg.startBoss();
tg.player.x = 60; tg.player.y = 60;
tg.bossAttack(tg.boss);
assert(!!tg.boss.telegraph && tg.boss.telegraph.timer === C.boss.telegraphTime &&
    tg.boss.telegraph.max === C.boss.telegraphTime &&
    typeof tg.boss.telegraph.angle === 'number', 'bossAttack arms 0.65s telegraph with locked angle');
const projBefore = tg.projectiles.length, hazBefore = tg.hazards.length, hpBeforeTg = tg.player.hp;
for (let i = 0; i < 10; ++i) tg.updateBoss(0.05); // 0.50s 仍在预警期
assert(!!tg.boss.telegraph && tg.projectiles.length === projBefore &&
    tg.hazards.length === hazBefore && tg.player.hp === hpBeforeTg,
    'telegraph phase releases no pattern damage');
for (let i = 0; i < 5; ++i) tg.updateBoss(0.05); // 预警结束
assert(tg.boss.telegraph === null, 'telegraph completes and releases the attack');

const dash = new SR.Game({ seed: 'dash-phase', characterId: 'reginald', themeId: 'hall' });
dash.obstacles = [];
dash.player.x = 1200; dash.player.y = 800;
const toucher = dash.spawnEnemy('slime', { x: dash.player.x + 6, y: dash.player.y });
toucher.moving = false; toucher.speed = 0;
dash.player.invuln = 1.0; dash.player.dashTimer = 0.5;
const dashHp = dash.player.hp, dashX = dash.player.x;
dash.updateEnemies(0.05);
assert(dash.player.hp === dashHp && Math.abs(dash.player.x - dashX) < 1e-6,
    'invuln/dash phases through monster contact damage and push');
dash.player.invuln = 0; dash.player.dashTimer = 0;
dash.updateEnemies(0.05);
assert(dash.player.hp < dashHp || Math.abs(dash.player.x - dashX) >= 1,
    'normal state still takes contact damage and push');
dash.player.x = 10; dash.player.dashTimer = 0.3; dash.player.dashVx = -900; dash.player.dashVy = 0;
dash.updatePlayer(0.05);
assert(dash.player.x >= C.canvas.wallThickness + dash.player.radius,
    'dashing player still collides with room wall');

assert(C.bonuses.cursedChestChance === 0.25 && C.bonuses.curseWaveCount === 2 &&
    C.bonuses.curseWaveMult === 1.3 && C.bonuses.cursedRelicPool.length > 0,
    'cursed chest chance, relic pool and 2-wave +30% cost configured');
let cursedRooms = 0;
for (let i = 0; i < 200; ++i) {
    const cp = new SR.Game({ seed: 'curse-prob-' + i, characterId: 'reginald', themeId: 'hall' });
    if (cp.props.chest && cp.props.chest.cursed) cursedRooms++;
}
assert(cursedRooms > 30 && cursedRooms < 70, 'cursed chest occurs at about 25% from the single rng stream');
const cc = new SR.Game({ seed: 'cursed-open', characterId: 'reginald', themeId: 'hall' });
const relicsBefore = cc.relics.length;
cc.props.chest = { x: cc.player.x, y: cc.player.y, radius: 24, opened: false, cursed: true };
cc.updatePickups(0.016);
assert(cc.relics.length === relicsBefore + 1 && cc.curseWavesLeft === 2 &&
    cc.curseWaveMult === 1.3 && cc.props.chest === null,
    'cursed chest grants a relic, disappears and applies 2-wave curse');
cc.wave = 1;
cc.startWave();
const cursedTarget = cc.waveTarget;
assert(cc.curseWavesLeft === 1 && cc.banner.text.indexOf('诅咒 +30%') >= 0,
    'first cursed wave has +30% banner and decrements curse');
const plainWave1 = Math.min(C.progression.waveTargetCap,
    Math.max(4, Math.round((4 + 1 * C.progression.waveTargetGrowth) * cc.map.waveMult)));
assert(cursedTarget === Math.min(C.progression.waveTargetCap, Math.round(plainWave1 * 1.3)),
    'cursed wave target is 1.3x normal');
cc.wave = 2; cc.startWave();
assert(cc.curseWavesLeft === 0, 'curse lasts exactly 2 waves');
cc.wave = 3; cc.startWave();
const plainWave3 = Math.min(C.progression.waveTargetCap,
    Math.max(4, Math.round((4 + 3 * C.progression.waveTargetGrowth) * cc.map.waveMult)));
assert(cc.waveTarget === plainWave3, 'wave spawn target returns to normal after curse expires');

const snapA = new SR.Game({ seed: 'snapshot-run', characterId: 'reginald', themeId: 'hall' });
snapA.runTime = 123.5;
snapA.stageClock = 77.25;
snapA.player.level = 4;
snapA.player.hp = 55;
snapA.stats.baseDamage = 175;
snapA.reactionCombo = 3;
snapA.reactionComboTimer = 1.2;
snapA.curseWavesLeft = 1;
snapA.elements.push('fire');
snapA.pendingChoices.push({ type: 'upgrade', context: 'level' });
snapA.props.chest = { x: 400, y: 400, radius: 24, opened: false, cursed: true };
snapA.chestRespawn = 12.5;
snapA.attackMode = 'melee';
const savedRng = snapA.rng.getState();
assert(SR.Game.saveSnapshot(snapA), 'active snapshot saved');
const seqA = [];
for (let i = 0; i < 8; ++i) seqA.push(snapA.rng.next());
const loaded = SR.Game.loadSnapshot();
assert(SR.Game.isValidSnapshot(loaded) && loaded.version === SR.Game.SNAPSHOT_VERSION,
    'versioned snapshot loads');
const snapB = new SR.Game({ seed: loaded.seedText, characterId: loaded.characterId,
    themeId: loaded.themeId, attackMode: loaded.attackMode });
assert(snapB.restore(loaded) && snapB.rng.getState() === savedRng, 'restore resets rng state exactly');
const seqB = [];
for (let i = 0; i < 8; ++i) seqB.push(snapB.rng.next());
assert(JSON.stringify(seqA) === JSON.stringify(seqB),
    'random sequence after resume equals uninterrupted play');
assert(snapB.player.level === 4 && snapB.player.hp === 55 && snapB.stats.baseDamage === 175 &&
    Math.abs(snapB.runTime - 123.5) < 1e-6 && Math.abs(snapB.stageClock - 77.25) < 1e-6 &&
    snapB.reactionCombo === 3 && Math.abs(snapB.reactionComboTimer - 1.2) < 1e-6 &&
    snapB.curseWavesLeft === 1 && snapB.elements[0] === 'fire' &&
    snapB.pendingChoices.length === 1 && !!snapB.props.chest && snapB.props.chest.cursed &&
    snapB.chestRespawn === 12.5 && snapB.attackMode === 'melee' && !snapB.paused,
    'HUD-relevant state, chest timer, combo timer and pending choices restored');
store[SR.Game.SNAPSHOT_KEY] = '{corrupted';
assert(SR.Game.loadSnapshot() === null, 'corrupted snapshot safely ignored');
SR.Game.saveSnapshot(snapA);
snapA.finishRun(false);
assert(SR.Game.loadSnapshot() === null, 'death immediately clears snapshot');
SR.Game.saveSnapshot(snapB);
snapB.finishRun(true);
assert(SR.Game.loadSnapshot() === null, 'victory immediately clears snapshot');

assert(/id="continueBtn"/.test(htmlSrc) && /id="saveExitBtn"/.test(htmlSrc) &&
    /id="comboHud"/.test(htmlSrc) && /id="bossTelegraph"/.test(htmlSrc) &&
    /id="curseHud"/.test(htmlSrc), 'menu continue, save-exit, combo, telegraph and curse DOM present');
assert(/refreshContinueBtn/.test(uiSrc) && /continueSnapshot/.test(uiSrc) &&
    /Platform\.saveSnapshot/.test(uiSrc) && /bossTelegraphFill/.test(uiSrc) &&
    /comboFill/.test(uiSrc) && /最高反应连击/.test(uiSrc),
    'snapshot, telegraph bar, combo bar and max-combo result wired in UI');
assert(/reactionFlash/.test(rendererSrc) && /drawBossTelegraph/.test(rendererSrc) &&
    /cursed/.test(spritesSrc), 'edge flash, telegraph outline and cursed chest visuals rendered');

// 9f. 用户贴纸怪物贴图资产与映射
const assetsDir = path.join(__dirname, '..', 'assets');
const artKeys = ['monster_slime', 'monster_cloud', 'monster_jelly', 'monster_ghost', 'monster_bee'];
assert(artKeys.every(function (k) {
    const f = path.join(assetsDir, k + '.png');
    return fs.existsSync(f) && fs.statSync(f).size > 10000;
}), '5 transparent sticker monster sprite assets present');
assert(SR.SpriteArt && artKeys.every(function (k) { return SR.SpriteArt.keys.indexOf(k) >= 0; }) &&
    ['slime', 'mini', 'archer', 'charger'].every(function (t) {
        return !!SR.SpriteArt.enemyArt[t] && !!SR.SpriteArt.eliteArt[t];
    }), 'all monster types and elite variants mapped to sticker art');
assert(/drawStickerEnemy/.test(spritesSrc) && /assets\//.test(spritesSrc) &&
    /if \(!drawStickerEnemy\(ctx, e\)\)/.test(spritesSrc),
    'enemy renderer uses sticker textures with vector fallback');

// 9g. 局外记录层 / 每日种子 / 平台适配层（零数值影响）
assert(SR.Meta.KEY === 'sr_starlight_corridor_meta' &&
    SR.Game.SNAPSHOT_KEY === 'sr_starlight_corridor_snapshot' &&
    SR.Meta.KEY !== SR.Game.SNAPSHOT_KEY, 'meta and snapshot use separate localStorage keys');
assert(SR.Meta.ACHIEVEMENTS.length >= 12 && SR.Meta.ACHIEVEMENTS.length <= 18,
    '12-18 zero-reward achievements');
SR.Meta.clear();
assert(SR.Meta.recordCodex('boss', 'cyclops_shaman') &&
    !SR.Meta.recordCodex('boss', 'cyclops_shaman'), 'codex dedupes ids');
assert(SR.Platform.unlockAchievement('cursed_chest') &&
    !SR.Platform.unlockAchievement('cursed_chest'), 'achievement unlocks only once');
assert(SR.Meta.get().achievements.indexOf('cursed_chest') >= 0,
    'web platform adapter forwards achievements to meta');
SR.Platform.setStat('reactions', 3);
assert(SR.Meta.get().stats.reactions === 3, 'web platform adapter forwards stats to meta');
store[SR.Meta.KEY] = '{corrupted';
SR.Meta.init();
assert(SR.Meta.get().achievements.length === 0 && SR.Meta.get().stats.totalRuns === 0,
    'corrupted meta resets safely');
const dMorning = new Date(2026, 11, 27, 9, 0, 0);
const dLate = new Date(2026, 11, 27, 23, 59, 0);
const dNext = new Date(2026, 11, 28, 0, 1, 0);
assert(SR.Meta.dailyKey(dMorning) === 'D-20261227' &&
    SR.Meta.dailyKey(dLate) === 'D-20261227' &&
    SR.Meta.dailyKey(dNext) === 'D-20261228',
    'daily seed stable within a local day and changes across days');
const ds = 'D-20261227';
const dRun = new SR.Game({ seed: ds, characterId: 'reginald', themeId: 'hall' });
dRun.runTime = 120; dRun.player.level = 5; dRun.statsRuntime.kills = 30;
dRun.finishRun(false);
assert(SR.Meta.getDailyBest(ds).bestTime === 120 && SR.Meta.getDailyBest('D-20261228') === null,
    'daily best recorded and isolated by date');
const dRun2 = new SR.Game({ seed: ds, characterId: 'reginald', themeId: 'hall' });
dRun2.runTime = 60; dRun2.statsRuntime.kills = 10;
dRun2.finishRun(false);
const dSummary = dRun2.resultSummary();
assert(SR.Meta.getDailyBest(ds).bestTime === 120 && dSummary.dailyBest.bestTime === 120 &&
    SR.Meta.get().achievements.indexOf('daily_challenge') >= 0,
    'daily best keeps best attempt and settlement exposes daily best');
SR.Meta.clear();
const mg = new SR.Game({ seed: 'meta-snapshot', characterId: 'reginald', themeId: 'hall' });
mg.startBoss();
assert(mg.metaRunInfo === undefined && SR.Platform.saveSnapshot(mg) &&
    !!SR.Platform.loadSnapshot(), 'platform snapshot save/load works');
SR.Meta.recordCodex('relic', 'star_charm');
SR.Platform.setStat('curseChests', 1);
mg.finishRun(false);
assert(SR.Platform.loadSnapshot() === null && SR.Meta.get().codex.relic.indexOf('star_charm') >= 0 &&
    SR.Meta.get().stats.curseChests === 1,
    'death clears snapshot while meta codex/achievements/best/stats persist');
const freshWithMeta = new SR.Game({ seed: 'zero-impact', characterId: 'reginald', themeId: 'hall' });
SR.Meta.clear();
const freshNoMeta = new SR.Game({ seed: 'zero-impact', characterId: 'reginald', themeId: 'hall' });
assert(JSON.stringify(freshWithMeta.stats) === JSON.stringify(freshNoMeta.stats) &&
    freshWithMeta.player.maxHp === freshNoMeta.player.maxHp &&
    freshWithMeta.player.xp === freshNoMeta.player.xp &&
    JSON.stringify(freshWithMeta.character) === JSON.stringify(freshNoMeta.character),
    'meta progression has zero numerical impact on combat');
assert(C.ROOM_TYPES && Object.keys(C.ROOM_TYPES).length === 3 &&
    /metaCodex\('room'/.test(engineSrc) && /metaCodex\('boss'/.test(engineSrc) &&
    /SR\.Platform && SR\.Platform\.clearSnapshot/.test(engineSrc),
    'engine records codex from config ids and uses platform for snapshots');
const htmlSrc2 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
assert(/src\/meta\.js\?v=57/.test(htmlSrc2) && /src\/platform\.js\?v=57/.test(htmlSrc2) &&
    /id="metaBtn"/.test(htmlSrc2) && /id="dailySeedBtn"/.test(htmlSrc2) &&
    /id="copyResultBtn"/.test(htmlSrc2) && /id="shareCardBtn"/.test(htmlSrc2) &&
    /id="shareModal"/.test(htmlSrc2),
    'meta/platform scripts and UI entries wired with v=48');

// 9h. 第四批：精细化性能优化、战斗反馈节流与切后台自动暂停
assert(SR.Game.SEPARATION_CELL === 80 && SR.Game.SFX_REACTION_CD === 0.08 &&
    SR.Game.REACTION_COMBO_CD >= 0.15 && SR.Game.REACTION_COMBO_CD <= 0.2 &&
    SR.Game.FX_LIMIT >= 150 && SR.Game.FX_LIMIT <= 200,
    'spatial hash cell, sfx/combo cooldowns and fx cap configured');
assert(/const grid = new Map\(\)/.test(engineSrc) &&
    /SEPARATION_CELL/.test(engineSrc) &&
    !/for \(let j = 0; j < this\.enemies\.length; \+\+j\)/.test(engineSrc),
    'enemy separation uses 80px spatial hash instead of O(n^2) scan');
const crowd = new SR.Game({ seed: 'spatial-hash', characterId: 'reginald', themeId: 'hall' });
crowd.obstacles = [];
crowd.player.x = 1200; crowd.player.y = 800;
for (let i = 0; i < 120; ++i) {
    const e = crowd.spawnEnemy('slime', {
        x: 600 + (i % 12) * 40, y: 400 + Math.floor(i / 12) * 40,
    });
    e.speed = 0;
}
crowd.updateEnemies(0.016);
assert(crowd.enemies.length === 120 && crowd.enemies.every(function (e) {
    return Number.isFinite(e.x) && Number.isFinite(e.y) &&
        e.x >= 0 && e.x <= C.canvas.roomWidth && e.y >= 0 && e.y <= C.canvas.roomHeight;
}), 'spatial hash separation keeps all 120 enemies finite and inside room');
assert(/forEachTarget\(fn\)/.test(engineSrc) && !/allTargets/.test(engineSrc) &&
    !/concat\(\[this\.boss\]\)/.test(engineSrc),
    'target iteration no longer allocates concat arrays');
assert(/inView\(x, y, r, pad\)/.test(rendererSrc) &&
    /if \(!this\.inView\(e\.x, e\.y, reach, 60\)\) continue/.test(rendererSrc) &&
    /if \(!this\.inView\(b\.x, b\.y, 28, 60\)\) continue/.test(rendererSrc) &&
    /if \(!this\.inView\(g\.x, g\.y, 16, 40\)\) continue/.test(rendererSrc),
    'viewport culling applied to enemies, projectiles and pickups');
const ambientBody = rendererSrc.slice(rendererSrc.indexOf('        drawAmbient(ctx, game) {'),
    rendererSrc.indexOf('        drawZone(ctx, game) {'));
assert(!/shadowBlur/.test(ambientBody) && /alpha \* 0\.28/.test(ambientBody) &&
    !/ctx\.rotate/.test(ambientBody), 'ambient particles use soft halo circles without shadowBlur');
assert(/roomCacheKey/.test(rendererSrc) && /createElement\('canvas'\)/.test(rendererSrc) &&
    /drawImage\(this\.roomCacheCanvas/.test(rendererSrc) &&
    /roomCacheKey !== th\.id/.test(rendererSrc),
    'static room layer cached offscreen by theme id');

const throttle = new SR.Game({ seed: 'feedback-throttle', characterId: 'reginald', themeId: 'hall' });
const realSfx = SR.SFX;
let reactionSfxCalls = 0;
SR.SFX = { reaction: function () { reactionSfxCalls++; } };
const trio = ['a', 'b', 'c'].map(function (k, i) {
    const e = throttle.spawnEnemy('slime', { x: throttle.player.x + 120 + i * 40, y: throttle.player.y });
    e.status.reactionCD = 0;
    return e;
});
trio.forEach(function (e) { throttle.triggerReaction('fire', 'lightning', e); });
assert(reactionSfxCalls === 1 && throttle.reactionCombo === 1 &&
    throttle.floats.filter(function (f) { return f.text.indexOf('反应 ×') >= 0; }).length === 3,
    'simultaneous AOE reactions throttle SFX and combo while keeping every float');
throttle.updateEffects(0.1); // sfxReactionCd 归零，reactionComboCd 仍剩 0.08
assert(throttle.sfxReactionCd === 0 && throttle.reactionComboCd > 0, 'sfx cooldown clears before combo cooldown');
trio[0].status.reactionCD = 0;
throttle.triggerReaction('fire', 'lightning', trio[0]);
assert(throttle.reactionCombo === 1, 'combo does not inflate inside global combo cooldown');
throttle.updateEffects(0.1); // reactionComboCd 归零
trio[1].status.reactionCD = 0;
throttle.triggerReaction('fire', 'lightning', trio[1]);
assert(throttle.reactionCombo === 2, 'combo advances after cooldown ends');
SR.SFX = realSfx;

const fxCap = new SR.Game({ seed: 'fx-cap', characterId: 'reginald', themeId: 'hall' });
for (let i = 0; i < SR.Game.FX_LIMIT + 40; ++i) fxCap.addFx({ id: i, life: 1, maxLife: 1 });
assert(fxCap.fx.length === SR.Game.FX_LIMIT && fxCap.fx[0].id === 40,
    'fx array capped by shifting oldest entries');
const outProj = new SR.Game({ seed: 'out-of-bounds', characterId: 'reginald', themeId: 'hall' });
outProj.projectiles.push({ x: C.canvas.roomWidth + 60, y: 400, vx: 100, vy: 0,
    radius: 6, life: 2, friendly: true, damage: 10, source: '测试', hitSet: [], pierce: 0 });
outProj.updateProjectiles(0.016);
assert(outProj.projectiles.length === 0, 'projectile outside room is culled before collision');
assert(/lastBuildTagsHtml/.test(uiSrc) && /tagsHtml !== this\.lastBuildTagsHtml/.test(uiSrc),
    'HUD build tags only rewrite DOM on string change');
const mainSrc = fs.readFileSync(path.join(src, 'main.js'), 'utf8');
assert(/hudAccumulator/.test(mainSrc) && /if \(!app\.game\.paused\) app\.syncHUD\(\)/.test(mainSrc),
    'main loop keeps hudAccumulator but skips HUD refresh while paused');
assert(/visibilitychange/.test(uiSrc) && /document\.hidden/.test(uiSrc) &&
    /g\.paused = true/.test(uiSrc) && /this\.clearInput\(\)/.test(uiSrc),
    'visibilitychange pauses via existing paused state and clears input');
const visMatch = /document\.addEventListener\('visibilitychange', \(\) => \{([\s\S]*?)\n            \}\);/.exec(uiSrc);
assert(!!visMatch, 'visibilitychange listener body extractable for runtime check');
let visClears = 0, visSyncs = 0;
const visApp = {
    game: { paused: false, phase: 'playing' },
    clearInput: function () { visClears++; },
    syncPanels: function () { visSyncs++; },
};
const visDoc = { hidden: true };
// 以 stub document 实际执行 ui.js 中的 visibilitychange 回调
// eslint-disable-next-line no-new-func
const visHandler = new Function('document', 'return function () { return () => {' +
    visMatch[1] + '}; };')(visDoc).call(visApp);
visHandler();
assert(visApp.game.paused === true && visClears === 1 && visSyncs === 1,
    'hidden tab pauses via paused flag, shows pause panel and clears input');
visDoc.hidden = false;
visHandler();
assert(visApp.game.paused === true && visClears === 1 && visSyncs === 1,
    'returning to visible tab does not auto-resume');
visApp.game.paused = true;
visDoc.hidden = true;
visHandler();
assert(visClears === 2 && visSyncs === 1, 'clearInput still runs when already paused without double pause');

// 9i. 第五批：规则型遗物 / 关间星轨赌约 / 开局变异 / 快照 v2 迁移（单局内生效，标准模式零回归）
const ruleRelics = C.bonuses.relics.filter(function (r) { return !!r.effect; });
const numRelics = C.bonuses.relics.filter(function (r) { return !r.effect; });
assert(ruleRelics.length === 8 && numRelics.length === 6 &&
    ruleRelics.every(function (r) { return C.bonuses.cursedRelicPool.indexOf(r.id) < 0; }) &&
    C.stagePacts.length === 4 && C.mutations.length === 4,
    '8 rule relics appended beside 6 pure numeric relics, 4 stage pacts and 4 mutations');
assert(SR.Meta.ACHIEVEMENTS.some(function (a) { return a.id === 'rule_relic'; }) &&
    SR.Meta.ACHIEVEMENTS.some(function (a) { return a.id === 'three_pacts'; }),
    'two new zero-reward achievements added');
function ruleRelic(id) {
    return C.bonuses.relics.find(function (r) { return r.effect === id; });
}
function pactById(id) {
    return C.stagePacts.find(function (p) { return p.id === id; });
}

// 标准模式与任意变异开局主 rng 序列完全一致（随机变异走独立派生 RNG）
const stdInit = new SR.Game({ seed: 'mut-rng', characterId: 'reginald', themeId: 'hall' });
const mutInit = new SR.Game({ seed: 'mut-rng', characterId: 'reginald', themeId: 'hall',
    mutation: 'flame_age' });
assert(stdInit.mutation === null && mutInit.mutation === 'flame_age' &&
    stdInit.rng.getState() === mutInit.rng.getState() &&
    stdInit.player.maxHp === mutInit.player.maxHp &&
    JSON.stringify(stdInit.stats) === JSON.stringify(mutInit.stats),
    'mutation does not alter opening state or main rng seed');
for (let i = 0; i < 20; ++i) assert(stdInit.rng.next() === mutInit.rng.next(),
    'mutation keeps main rng sequence identical');
const derivedA = SR.createRng(SR.hashSeed('mut-rng|mutation'));
const derivedB = SR.createRng(SR.hashSeed('mut-rng|mutation'));
assert(derivedA.pick(C.mutations).id === derivedB.pick(C.mutations).id,
    'random mutation uses deterministic derived RNG');

// 8 件规则型遗物逐件验证
SR.Meta.clear();
const prism = new SR.Game({ seed: 'relic-prism', characterId: 'reginald', themeId: 'hall' });
prism.grantRelic(ruleRelic('prism_lens'), null);
const p1 = prism.spawnEnemy('slime', { x: prism.player.x + 40, y: prism.player.y });
const p2 = prism.spawnEnemy('slime', { x: p1.x + 60, y: p1.y });
prism.projectiles.push({ friendly: true, x: p1.x - 8, y: p1.y, vx: 100, vy: 0, speed: 100,
    damage: 10, crit: false, element: null, pierce: 0, source: '测试', radius: 6, color: '#fff',
    life: 1, hitSet: [], returned: false, prismBounced: false, boomerang: false, homing: false });
prism.updateProjectiles(0.016);
prism.updateProjectiles(0.35);
assert(prism.relicFlags.prism_lens === true && p1.hp < p1.maxHp && p2.hp < p2.maxHp &&
    (prism.statsRuntime.sources['输出 · 弹射棱镜'] || 0) > 0 &&
    SR.Meta.get().achievements.indexOf('rule_relic') >= 0,
    'prism_lens bounces one hit to another enemy within 120px and unlocks rule relic achievement');

const ember = new SR.Game({ seed: 'relic-ember', characterId: 'reginald', themeId: 'hall' });
ember.grantRelic(ruleRelic('ember_core'), null);
const burned = ember.spawnEnemy('slime', { x: ember.player.x + 40, y: ember.player.y });
ember.killEnemy(ember.spawnEnemy('slime', { x: burned.x, y: burned.y }), '测试');
assert(ember.hazards.some(function (h) {
    return h.type === 'sun_field' && h.element === 'fire' && Math.abs(h.timeLeft - 1.0) < 1e-6;
}), 'ember_core leaves a 1-second fire tile on kill');
ember.updateHazards(0.25);
assert(burned.status.fire > 0, 'ember_core fire tile applies burn status');

const echo = new SR.Game({ seed: 'relic-echo', characterId: 'reginald', themeId: 'hall' });
echo.grantRelic(ruleRelic('dash_echo'), null);
echo.input.dash = true;
echo.updatePlayer(0.016);
assert(echo.pendingBlasts.length === 3 &&
    echo.pendingBlasts.every(function (b) { return Math.abs(b.timeLeft - 0.4) < 1e-6; }),
    'dash_echo drops 3 stardust blasts along dash path exploding after 0.4s');
const echoTarget = echo.spawnEnemy('slime', { x: echo.player.x + 60, y: echo.player.y });
echoTarget.hp = 100000;
const echoHp = echoTarget.hp;
echo.updatePendingBlasts(0.42);
assert(echo.pendingBlasts.length === 0 && echoTarget.hp < echoHp,
    'dash_echo stardust explodes and damages nearby enemies');

const blood = new SR.Game({ seed: 'relic-blood', characterId: 'reginald', themeId: 'hall' });
const baseHp = blood.player.maxHp;
blood.grantRelic(ruleRelic('blood_pact'), null);
assert(blood.player.maxHp === Math.round(baseHp * 0.80) &&
    Math.abs(blood.stats.lifesteal - 0.08) < 1e-6 &&
    blood.lifestealBudget <= blood.player.maxHp * C.stats.lifestealCardBudget + 1e-6,
    'blood_pact reduces maxHp 20%, adds 8% lifesteal within double caps');

const comboRelic = new SR.Game({ seed: 'relic-combo', characterId: 'reginald', themeId: 'hall' });
const comboPlain = new SR.Game({ seed: 'relic-combo', characterId: 'reginald', themeId: 'hall' });
comboRelic.grantRelic(ruleRelic('combo_resonance'), null);
comboRelic.reactionCombo = 10;
const crTarget = comboRelic.spawnEnemy('slime', { x: 800, y: 800 });
crTarget.hp = 1000;
const cpTarget = comboPlain.spawnEnemy('slime', { x: 800, y: 800 });
cpTarget.hp = 1000;
comboRelic.damageEnemy(crTarget, 100, '测试', null, false, true);
comboPlain.damageEnemy(cpTarget, 100, '测试', null, false, true);
assert(Math.abs((1000 - crTarget.hp) - 130) < 1e-6 &&
    Math.abs((1000 - cpTarget.hp) - 100) < 1e-6,
    'combo_resonance adds 3% damage per combo capped at +30%');

const ward = new SR.Game({ seed: 'relic-ward', characterId: 'reginald', themeId: 'hall' });
ward.grantRelic(ruleRelic('curse_ward'), null);
ward.openRelic({ x: ward.player.x, y: ward.player.y, cursed: true });
assert(ward.curseWavesLeft === 2 && Math.abs(ward.curseWaveMult - 1.10) < 1e-6 &&
    ward.pendingChoices.some(function (c) { return c.type === 'relic' && c.options.length === 2; }),
    'curse_ward lowers curse wave bonus to +10% and grants 2-relic choice');
ward.wave = 1; ward.startWave();
assert(ward.banner.text.indexOf('诅咒 +10%') >= 0, 'curse_ward banner shows +10%');
assert(ward.openPendingChoice() && ward.phase === 'relic' && ward.relicChoices.length === 2,
    'curse_ward relic choice opens via floating choice queue');
const relicsBeforeChoice = ward.relics.length;
ward.chooseRelic(0);
assert(ward.phase === 'playing' && ward.relicChoices.length === 0 &&
    ward.relics.length === relicsBeforeChoice + 1,
    'curse_ward relic choice applies one relic and resumes play');

const convert = new SR.Game({ seed: 'relic-convert', characterId: 'reginald', themeId: 'hall' });
convert.grantRelic(ruleRelic('xp_convert'), null);
for (let i = 0; i < 10; ++i) convert.countXpOrb();
assert(convert.xpOrbCount === 0 && convert.forcedCritCharges === 1,
    'xp_convert turns every 10 picked orbs into a guaranteed crit charge');
const critRngState = convert.rng.getState();
const forcedHit = convert.computeHitDamage(false, null);
assert(forcedHit.crit === true && convert.forcedCritCharges === 0 &&
    convert.rng.getState() === critRngState,
    'guaranteed crit consumes charge without consuming crit roll');

const fury = new SR.Game({ seed: 'relic-fury', characterId: 'reginald', themeId: 'hall' });
const furyPlain = new SR.Game({ seed: 'relic-fury', characterId: 'reginald', themeId: 'hall' });
const intervalFull = fury.attackInterval();
fury.grantRelic(ruleRelic('low_hp_fury'), null);
fury.player.hp = fury.player.maxHp * 0.2;
assert(Math.abs(fury.attackInterval() - intervalFull / 1.35) < 1e-6,
    'low_hp_fury increases attack speed by 35% below 35% HP');
furyPlain.player.hp = furyPlain.player.maxHp * 0.2;
fury.player.invuln = 0; furyPlain.player.invuln = 0;
fury.applyDamageToPlayer(10, '测试');
furyPlain.applyDamageToPlayer(10, '测试');
assert(Math.abs(fury.statsRuntime.damageTaken - furyPlain.statsRuntime.damageTaken * 1.2) < 1e-6,
    'low_hp_fury increases taken damage by 20% below 35% HP');

// 关间「星轨赌约」：主 rng 抽 2 条、未选不可推进、4 条效果、3 条成就
SR.Meta.clear();
const pactFlow = new SR.Game({ seed: 'pact-flow', characterId: 'reginald', themeId: 'hall' });
pactFlow.startBoss(); pactFlow.boss.hp = 0; pactFlow.finishBoss();
assert(pactFlow.phase === 'boss_clear' && pactFlow.pactSelected === true &&
    pactFlow.stagePactChoices.length === 0, 'no pact rolled before UI enters stage clear');
const pactRngBefore = pactFlow.rng.getState();
pactFlow.ensureStagePactChoices();
assert(pactFlow.rng.getState() !== pactRngBefore && pactFlow.stagePactChoices.length === 2 &&
    pactFlow.stagePactChoices[0].id !== pactFlow.stagePactChoices[1].id &&
    pactFlow.pactSelected === false, 'stage clear rolls 2 distinct pacts from main rng');
pactFlow.nextStage();
assert(pactFlow.stageIndex === 0 && pactFlow.phase === 'boss_clear',
    'nextStage blocked until a stage pact is chosen');
assert(pactFlow.chooseStagePact(pactFlow.stagePactChoices[0].id) && pactFlow.pactSelected === true,
    'choosing a pact unlocks next stage');
pactFlow.nextStage();
assert(pactFlow.stageIndex === 1 && pactFlow.phase === 'playing', 'next stage proceeds after pact');

const greedy = new SR.Game({ seed: 'pact-greedy', characterId: 'reginald', themeId: 'hall' });
const greedyBase = new SR.Game({ seed: 'pact-greedy', characterId: 'reginald', themeId: 'hall' });
greedy.stagePacts.push('greedy_orbit');
greedy.wave = 1; greedy.startWave(); greedyBase.wave = 1; greedyBase.startWave();
assert(greedy.waveTarget === Math.round(greedyBase.waveTarget * 1.2),
    'greedy_orbit raises wave target by 20%');
greedy.gainXp(20); greedyBase.gainXp(20);
assert(Math.abs(greedy.player.xp - greedyBase.player.xp * 1.3) < 1e-6,
    'greedy_orbit raises xp/drop gain by 30%');

const fragile = new SR.Game({ seed: 'pact-fragile', characterId: 'reginald', themeId: 'hall' });
const fragHp = fragile.player.maxHp;
fragile.phase = 'boss_clear';
fragile.stagePactChoices = [pactById('fragile_ward')];
fragile.pactSelected = false;
assert(fragile.chooseStagePact('fragile_ward') &&
    fragile.player.maxHp === Math.round(fragHp * 0.85) &&
    Math.abs(fragile.dashCooldownTotal() - (C.player.dashCooldown - 1.2)) < 1e-6,
    'fragile_ward lowers maxHp 15% and dash cooldown by 1.2s');

const overload = new SR.Game({ seed: 'pact-overload', characterId: 'reginald', themeId: 'hall' });
const overloadPlain = new SR.Game({ seed: 'pact-overload', characterId: 'reginald', themeId: 'hall' });
overload.stagePacts.push('overload_element');
assert(overload.comboWindow() === C.elements.comboWindow - 1,
    'overload_element shortens reaction combo window by 1s');
const o1 = overload.spawnEnemy('slime', { x: 900, y: 700 });
const o2 = overloadPlain.spawnEnemy('slime', { x: 900, y: 700 });
o1.hp = 1000; o2.hp = 1000;
o1.status.reactionCD = 0; o2.status.reactionCD = 0;
overload.triggerReaction('fire', 'lightning', o1);
overloadPlain.triggerReaction('fire', 'lightning', o2);
assert((1000 - o1.hp) > (1000 - o2.hp) * 1.4,
    'overload_element boosts reaction damage by 50%');

const minimal = new SR.Game({ seed: 'pact-minimal', characterId: 'reginald', themeId: 'hall' });
minimal.stagePacts.push('minimalism');
assert(minimal.upgradeCardCount() === 4,
    'minimalism grants one extra upgrade card');
const miniCards = SR.drawUpgradeOptions(minimal.rng, minimal.stats, minimal.stats.luck,
    null, minimal.upgradeCardCount(), minimal.cardDrawOptions());
assert(miniCards.length === 4 && miniCards.every(function (c) {
    return c.tier.id === 'common' || c.tier.id === 'elite';
}), 'minimalism draws 4 white/blue-only cards');

const threePacts = new SR.Game({ seed: 'pact-three', characterId: 'reginald', themeId: 'hall' });
threePacts.stagePacts = ['greedy_orbit', 'fragile_ward'];
threePacts.stagePactChoices = [pactById('minimalism')];
threePacts.pactSelected = false;
threePacts.phase = 'boss_clear';
threePacts.chooseStagePact('minimalism');
assert(SR.Meta.get().achievements.indexOf('three_pacts') >= 0,
    'collecting 3 stage pacts in one run unlocks zero-reward achievement');
pactFlow.clearedBosses = 3; pactFlow.endlessMode = false;
pactFlow.phase = 'boss_clear'; pactFlow.boss = null; pactFlow.startBoss();
pactFlow.boss.hp = 0; pactFlow.finishBoss();
assert(pactFlow.phase === 'victory_choice', '3rd boss victory opens settlement/endless without pact');

// 开局 4 条全局变异
const flame = new SR.Game({ seed: 'mut-flame', characterId: 'reginald', themeId: 'hall',
    mutation: 'flame_age' });
const flamePlain = new SR.Game({ seed: 'mut-flame', characterId: 'reginald', themeId: 'hall' });
const fBurnT = flame.spawnEnemy('slime', { x: 900, y: 700 });
const fBurnP = flamePlain.spawnEnemy('slime', { x: 900, y: 700 });
fBurnT.hp = 1000; fBurnP.hp = 1000;
flame.damageEnemy(fBurnT, 10, '灼烧', null, false, true);
flamePlain.damageEnemy(fBurnP, 10, '灼烧', null, false, true);
assert(Math.abs((1000 - fBurnT.hp) - 16) < 1e-6 && Math.abs((1000 - fBurnP.hp) - 10) < 1e-6,
    'flame_age boosts fire/burn damage by 60%');
flame.player.hp = flame.player.maxHp; flame.player.invuln = 0;
flame.updateEffects(1.05);
assert(flame.player.hp < flame.player.maxHp && flame.statsRuntime.damageTaken >= 1,
    'flame_age burns player 1 HP per second via existing damage path');
const hpPaused = flame.player.hp;
flame.paused = true;
flame.updateEffects(5);
assert(flame.player.hp === hpPaused, 'mutation burn does not tick while paused');

const swarm = new SR.Game({ seed: 'mut-swarm', characterId: 'reginald', themeId: 'hall',
    mutation: 'swarm_surge' });
const swarmPlain = new SR.Game({ seed: 'mut-swarm', characterId: 'reginald', themeId: 'hall' });
assert(Math.abs(swarm.spawnRate() - swarmPlain.spawnRate() * 1.35) < 1e-6,
    'swarm_surge raises spawn rate by 35%');
swarm.gainXp(20); swarmPlain.gainXp(20);
assert(Math.abs(swarm.player.xp - swarmPlain.player.xp * 1.35) < 1e-6,
    'swarm_surge raises xp gain by 35%');

const hell = new SR.Game({ seed: 'mut-hell', characterId: 'reginald', themeId: 'hall',
    mutation: 'bullet_hell' });
assert(Math.abs(hell.dashCooldownTotal() - (C.player.dashCooldown - 1.5)) < 1e-6,
    'bullet_hell lowers dash cooldown by 1.5s');
hell.spawnEnemyProjectile(100, 100, 200, 100, 100, 5, '#fff', false);
const hpProj = hell.projectiles[hell.projectiles.length - 1];
assert(Math.abs(Math.hypot(hpProj.vx, hpProj.vy) - 125) < 1e-6,
    'bullet_hell raises enemy projectile speed by 25%');

const boon = new SR.Game({ seed: 'mut-boon', characterId: 'reginald', themeId: 'hall',
    mutation: 'element_boon' });
const boonPlain = new SR.Game({ seed: 'mut-boon', characterId: 'reginald', themeId: 'hall' });
boon.gainXp(180);
assert(boon.player.level === 3 && boon.elements.length === 2,
    'element_boon grants 2 elements at level 3 directly');
boonPlain.rng.setState(boon.rng.getState());
boon.startBoss(); boonPlain.startBoss();
assert(boon.boss.template.id === boonPlain.boss.template.id &&
    Math.abs(boon.boss.maxHp - boonPlain.boss.maxHp * 1.25) <= 2,
    'element_boon raises boss HP by 25%');

// 快照 v2 与 v1 迁移、死亡归零
assert(SR.Game.SNAPSHOT_VERSION === 2, 'snapshot version bumped to 2');
const v2 = new SR.Game({ seed: 'snap-v2', characterId: 'reginald', themeId: 'hall',
    mutation: 'swarm_surge' });
v2.relicFlags.prism_lens = true;
v2.stagePacts.push('greedy_orbit');
SR.Game.saveSnapshot(v2);
const d2 = SR.Game.loadSnapshot();
assert(d2 && d2.version === 2 && d2.mutation === 'swarm_surge' &&
    d2.relicFlags.prism_lens === true && d2.stagePacts[0] === 'greedy_orbit',
    'v2 snapshot stores relicFlags, stagePacts and mutation');
const snapRestoreV2 = new SR.Game({ seed: 'snap-v2', characterId: 'reginald', themeId: 'hall' });
assert(snapRestoreV2.restore(d2) && snapRestoreV2.mutation === 'swarm_surge' &&
    snapRestoreV2.relicFlags.prism_lens === true &&
    snapRestoreV2.stagePacts[0] === 'greedy_orbit' && snapRestoreV2.rng.getState() === d2.rngState,
    'v2 snapshot restores exact rng and new fields');
const d1 = JSON.parse(JSON.stringify(d2));
d1.version = 1;
delete d1.relicFlags; delete d1.stagePacts; delete d1.mutation;
delete d1.stagePactChoices; delete d1.pactSelected; delete d1.pactStep;
store[SR.Game.SNAPSHOT_KEY] = JSON.stringify(d1);
const legacy = SR.Game.loadSnapshot();
const snapRestoreV1 = new SR.Game({ seed: 'snap-v2', characterId: 'reginald', themeId: 'hall' });
assert(!!legacy && snapRestoreV1.restore(legacy) && legacy.version === 2 &&
    legacy.migratedFromV1 === true && snapRestoreV1.mutation === null &&
    Object.keys(snapRestoreV1.relicFlags).length === 0 &&
    snapRestoreV1.stagePacts.length === 0 && snapRestoreV1.pactSelected === true &&
    snapRestoreV1.rng.getState() === d2.rngState,
    'v1 snapshot migrates to v2 with default fields and preserves rng');
v2.finishRun(false);
const afterDeath = new SR.Game({ seed: 'snap-v2', characterId: 'reginald', themeId: 'hall' });
assert(SR.Game.loadSnapshot() === null && afterDeath.mutation === null &&
    afterDeath.stagePacts.length === 0 && Object.keys(afterDeath.relicFlags).length === 0 &&
    afterDeath.player.maxHp === 100 * afterDeath.character.hpMult &&
    SR.Meta.get().stats.totalRuns > 0 &&
    SR.Meta.get().achievements.indexOf('three_pacts') >= 0,
    'death clears v2 in-run state while meta achievements persist');
const rSummary = afterDeath.resultSummary();
assert(rSummary.mutation === null && rSummary.mutationName === '标准（无变异）' &&
    Array.isArray(rSummary.stagePacts) && Array.isArray(rSummary.pactNames),
    'result summary exposes mutation and stage pact names');

assert(/id="mutationCards"/.test(htmlSrc2) && /id="stagePactWrap"/.test(htmlSrc2) &&
    /id="stagePactCards"/.test(htmlSrc2) && /id="relicPanel"/.test(htmlSrc2) &&
    /src\/config\.js\?v=57/.test(htmlSrc2) && /src\/engine\.js\?v=57/.test(htmlSrc2) &&
    /src\/ui\.js\?v=57/.test(htmlSrc2),
    'v=54 menu mutation, stage pact and relic choice DOM wired');
assert(/buildMutationCards/.test(uiSrc) && /renderStagePactPanel/.test(uiSrc) &&
    /chooseStagePact/.test(uiSrc) && /mutationName/.test(uiSrc) && /pactNames/.test(uiSrc) &&
    /g\.pactSelected/.test(uiSrc),
    'UI wires mutation selector, stage pact choice and settlement/share display');
assert(/createRng\(SR\.hashSeed\(seed \+ '\|mutation'\)\)/.test(uiSrc) &&
    /Game\.isValidSnapshot = function \(data\) \{[\s\S]*data\.version === 1/.test(engineSrc) &&
    /this\.contract = false;[\s\S]*this\.stagePacts = \[\];/.test(engineSrc),
    'derived mutation RNG, v1 snapshot migration and pact/contract naming separation in place');

// 9j. 修复：属性卡 0% 增幅回归 + 推光球 / 火盆不穿石头
const nullOptsCards = SR.drawUpgradeOptions(SR.createRng(SR.hashSeed('null-opts')),
    baseStats, 10, null, 3, null);
assert(nullOptsCards.length === 3 && nullOptsCards.every(function (c) {
    return c.inc >= C.cards.minIncrease && c.inc <= C.cards.maxIncrease &&
        c.tier === SR.cardTierFor(c.inc) &&
        (c.kind === 'signature' || (c.statKey === 'attackIntervalMult' ? c.delta < 0 : c.delta > 0));
}), 'null draw options still roll 10-50% cards with matching tier');
const engineCards = new SR.Game({ seed: 'engine-card-inc', characterId: 'reginald', themeId: 'hall' });
engineCards.openUpgradeChoices('level');
assert(engineCards.upgradeChoices.length >= 3 && engineCards.upgradeChoices.every(function (c) {
    return c.inc >= C.cards.minIncrease && c.inc <= C.cards.maxIncrease &&
        c.tier === SR.cardTierFor(c.inc) &&
        (c.kind === 'signature' || (c.statKey === 'attackIntervalMult' ? c.delta < 0 : c.delta > 0));
}), 'engine upgrade roll never produces 0% legendary cards');
const minimalCards = new SR.Game({ seed: 'minimal-card-inc', characterId: 'reginald', themeId: 'hall' });
minimalCards.stagePacts.push('minimalism');
minimalCards.openUpgradeChoices('level');
assert(minimalCards.upgradeChoices.length === 4 && minimalCards.upgradeChoices.every(function (c) {
    return c.inc >= C.cards.minIncrease && c.inc <= 0.29 &&
        (c.tier.id === 'common' || c.tier.id === 'elite');
}), 'minimalism still rolls valid white/blue 10-29% cards');

let orbSpawnChecks = 0;
let brazierSpawnChecks = 0;
for (const mapId of C.dungeon.mapOrder) {
    for (let t = 0; t < C.dungeon.templates.length; ++t) {
        const qg = new SR.Game({ seed: 'quest-rock-' + mapId + '-' + t,
            characterId: 'reginald', themeId: mapId });
        qg.obstacles = [];
        qg.buildObstacles();
        qg.setupQuest(C.quests.find(function (q) { return q.id === 'orb'; }));
        const orb = qg.props.orb, goal = qg.props.orbGoal;
        assert(orb && goal && !qg.insideObstacle(orb.x, orb.y, orb.radius + 2) &&
            !qg.insideObstacle(goal.x, goal.y, 46) &&
            qg.segmentClearOfObstacles(orb.x, orb.y, goal.x, goal.y, orb.radius + 2),
            'push-orb start, goal and path stay clear of rocks on ' + mapId + ' template ' + t);
        orbSpawnChecks++;
        qg.setupQuest(C.quests.find(function (q) { return q.id === 'braziers'; }));
        assert(qg.props.braziers.every(function (b) {
            return !qg.insideObstacle(b.x, b.y, b.radius + 2);
        }), 'braziers never spawn inside rocks on ' + mapId + ' template ' + t);
        brazierSpawnChecks++;
    }
}
assert(orbSpawnChecks === 40 && brazierSpawnChecks === 40, 'all 5 maps x 8 templates checked');
const push = new SR.Game({ seed: 'orb-push-rock', characterId: 'reginald', themeId: 'hall' });
const rock = push.obstacles[0];
push.props.orb = { x: rock.x - 60, y: rock.y + rock.h / 2, vx: 0, vy: 0, radius: 20 };
push.props.orbGoal = { x: rock.x + rock.w + 120, y: rock.y + rock.h / 2, radius: 42 };
push.player.x = push.props.orb.x - 40;
push.player.y = push.props.orb.y;
for (let i = 0; i < 20; ++i) push.updatePickups(0.05);
assert(!push.insideObstacle(push.props.orb.x, push.props.orb.y, push.props.orb.radius + 1),
    'pushing orb against a rock never buries it inside the rock');

// 9k. 修复：大宝剑 / 太阳脉冲自动索敌范围与实际挥砍半径一致，选元素后不再空挥
for (const charId of ['ludwig', 'sun_mage']) {
    for (const lv of [1, 3, 10]) {
        const mg = new SR.Game({ seed: 'melee-no-whiff-' + charId + '-' + lv,
            characterId: charId, themeId: 'hall' });
        mg.elements = ['lightning'];
        mg.spellLevel = lv;
        mg.obstacles = [];
        mg.player.x = 1200; mg.player.y = 800;
        const reach = mg.weaponRadius(mg.weaponForMode());
        const near = mg.spawnEnemy('slime', { x: 1200 + reach + 5, y: 800 });
        near.speed = 0; near.attackTimer = 99;
        const nearHp = near.hp;
        mg.attackTimer = 0;
        mg.updateAutoAttack(0.016);
        assert(mg.fx.length > 0 && near.hp < nearHp && near.status.lightning > 0,
            'acquired target is hit by first swing with lightning at ' + charId + ' Lv.' + lv);
        const far = new SR.Game({ seed: 'melee-no-whiff-far-' + charId + '-' + lv,
            characterId: charId, themeId: 'hall' });
        far.elements = ['lightning'];
        far.spellLevel = lv;
        far.obstacles = [];
        far.player.x = 1200; far.player.y = 800;
        const out = far.spawnEnemy('slime', { x: 1200 + far.weaponRadius(far.weaponForMode()) + 12, y: 800 });
        out.speed = 0; out.attackTimer = 99;
        far.attackTimer = 0;
        far.updateAutoAttack(0.016);
        assert(far.fx.length === 0 && out.hp === out.maxHp,
            'out-of-reach enemy never triggers an empty auto swing at ' + charId + ' Lv.' + lv);
    }
}

// 9l. 每角色三种攻击形态（远程 / 近战 / 法术范围）与地形机制
assert(C.attackFormOrder.join(',') === 'ranged,melee,spell' &&
    C.attackForms.ranged && C.attackForms.melee && C.attackForms.spell,
    'three attack form categories configured');
for (const ch of C.characters) {
    const kit = C.characterKits[ch.id];
    assert(kit && C.attackFormOrder.every(function (m) {
        const w = C.weapons[kit[m]];
        return w && w.category === m;
    }), 'character ' + ch.id + ' has ranged, melee and spell forms');
}
for (const wid of ['star_blade', 'star_nova', 'sword_wave', 'earth_shock',
    'solar_saber', 'sun_flare', 'moon_sickle', 'lunar_tide']) {
    assert(!!C.weapons[wid], 'new form weapon ' + wid + ' defined');
}
assert(C.terrain && C.terrain.types.river && C.terrain.themes.hall &&
    C.dungeon.mapOrder.every(function (m) { return !!C.terrain.themes[m]; }),
    'terrain types and all five map themes configured');

for (const ch of C.characters) {
    const kit = C.characterKits[ch.id];
    const fg = new SR.Game({ seed: 'forms-' + ch.id, characterId: ch.id,
        themeId: 'hall', attackMode: ch.attackType, attackForm: kit[ch.attackType] });
    assert(fg.attackForm === kit[ch.attackType], 'initial form uses character kit');
    const visited = [];
    for (let i = 0; i < 3; ++i) {
        assert(fg.cycleAttackMode() === true, 'F cycle succeeds');
        visited.push(fg.attackMode);
        assert(fg.attackForm === kit[fg.attackMode] &&
            C.weapons[fg.weaponForMode()].category === fg.attackMode,
            'form ' + fg.attackMode + ' maps to character-specific weapon');
    }
    assert(new Set(visited).size === 3, 'F cycle visits all three forms for ' + ch.id);
}

for (const ch of C.characters) {
    const kit = C.characterKits[ch.id];
    for (const mode of C.attackFormOrder) {
        const dg = new SR.Game({ seed: 'form-hit-' + ch.id + '-' + mode,
            characterId: ch.id, themeId: 'hall', attackMode: mode, attackForm: kit[mode] });
        dg.obstacles = []; dg.terrain = [];
        dg.player.x = 1200; dg.player.y = 800;
        const target = dg.spawnEnemy('slime', { x: 1260, y: 800 });
        target.speed = 0; target.attackTimer = 99;
        const hp0 = target.hp;
        dg.attackTimer = 0;
        dg.updateAutoAttack(0.016);
        for (let i = 0; i < 45; ++i) dg.update(1 / 60);
        assert(dg.statsRuntime.damageDealt > 0 && target.hp < hp0,
            ch.id + ' ' + mode + ' form actually damages target');
    }
}

C.dungeon.mapOrder.forEach(function (key) {
    const g = new SR.Game({ seed: 'terrain-check', characterId: 'reginald', themeId: key });
    const river = g.terrain.find(function (p) { return p.kind === 'river'; });
    assert(!!river && river.type === C.terrain.themes[key].river,
        key + ' generates themed river');
    assert(g.terrainAt(river.points[4].x, river.points[4].y) === river,
        key + ' terrainAt detects river');
    const altar = g.terrain.find(function (p) { return p.type === 'altar'; });
    assert(!!altar && g.terrainAt(altar.x, altar.y) === altar,
        key + ' generates star altar');
    const same = new SR.Game({ seed: 'terrain-check', characterId: 'reginald', themeId: key });
    assert(JSON.stringify(g.terrain) === JSON.stringify(same.terrain),
        key + ' terrain is deterministic without consuming main rng');
});

const flowG = new SR.Game({ seed: 'flow-test', characterId: 'reginald', themeId: 'hall' });
const fRiver = flowG.terrain.find(function (p) { return p.kind === 'river'; });
flowG.obstacles = [];
flowG.player.x = fRiver.points[6].x;
flowG.player.y = fRiver.points[6].y;
const flowX0 = flowG.player.x;
const flowY0 = flowG.player.y;
for (let i = 0; i < 10; ++i) flowG.updatePlayer(1 / 60);
assert(Math.hypot(flowG.player.x - flowX0, flowG.player.y - flowY0) > 2,
    'river flow pushes idle player');

const conduct = new SR.Game({ seed: 'conduct', characterId: 'reginald', themeId: 'hall' });
conduct.elements = ['lightning']; conduct.obstacles = [];
const cRiver = conduct.terrain.find(function (p) { return p.kind === 'river'; });
conduct.terrain = [cRiver];
conduct.player.x = cRiver.points[6].x; conduct.player.y = cRiver.points[6].y;
const ce = conduct.spawnEnemy('slime', { x: conduct.player.x + 50, y: conduct.player.y });
ce.speed = 0; ce.attackTimer = 99;
const dry = new SR.Game({ seed: 'conduct', characterId: 'reginald', themeId: 'hall' });
dry.elements = ['lightning']; dry.obstacles = []; dry.terrain = [];
dry.player.x = conduct.player.x; dry.player.y = conduct.player.y;
const de = dry.spawnEnemy('slime', { x: dry.player.x + 50, y: dry.player.y });
de.speed = 0; de.attackTimer = 99;
conduct.damageEnemy(ce, 20, '测试', 'lightning', false);
dry.damageEnemy(de, 20, '测试', 'lightning', false);
assert((20 - ce.hp) > (20 - de.hp) * 1.4, 'conductive river boosts lightning damage');

const altarG = new SR.Game({ seed: 'altar-test', characterId: 'reginald', themeId: 'hall' });
altarG.obstacles = [];
altarG.terrain = [{ kind: 'zone', shape: 'circle', type: 'altar', x: 1200, y: 800, r: 95 }];
altarG.player.x = 1200; altarG.player.y = 800;
assert(Math.abs(altarG.attackInterval() -
    C.player.attackInterval * C.terrain.types.altar.attackIntervalMult) < 1e-6,
    'star altar boosts attack speed');

const lavaG = new SR.Game({ seed: 'lava-test', characterId: 'reginald', themeId: 'forge' });
lavaG.obstacles = [];
lavaG.terrain = [{ kind: 'zone', shape: 'circle', type: 'lava_river', x: 1200, y: 800, r: 120 }];
lavaG.player.x = 1200; lavaG.player.y = 800; lavaG.player.invuln = 0;
const le = lavaG.spawnEnemy('slime', { x: 1230, y: 800 });
le.speed = 0; le.attackTimer = 99;
const lavaHpP = lavaG.player.hp;
const lavaHpE = le.hp;
for (let i = 0; i < 40; ++i) lavaG.updateTerrain(1 / 60);
assert(lavaG.player.hp < lavaHpP && le.hp < lavaHpE,
    'lava river damages both player and enemies');

const iceG = new SR.Game({ seed: 'ice-test', characterId: 'reginald', themeId: 'frost' });
iceG.obstacles = [];
iceG.terrain = [{ kind: 'zone', shape: 'rect', type: 'ice', x: 1000, y: 700, w: 500, h: 300 }];
iceG.player.x = 1100; iceG.player.y = 800;
iceG.input.right = true;
for (let i = 0; i < 10; ++i) iceG.updatePlayer(1 / 60);
iceG.input.right = false;
const slideX0 = iceG.player.x;
for (let i = 0; i < 10; ++i) iceG.updatePlayer(1 / 60);
assert(iceG.player.x > slideX0 + 2, 'ice surface preserves slide inertia');

const tsG = new SR.Game({ seed: 'terrain-snap', characterId: 'ludwig', themeId: 'forge' });
SR.Game.saveSnapshot(tsG);
const tsData = SR.Game.loadSnapshot();
const tsRestored = new SR.Game({ seed: tsData.seedText,
    characterId: tsData.characterId, themeId: tsData.themeId });
assert(tsRestored.restore(tsData) &&
    JSON.stringify(tsRestored.terrain) === JSON.stringify(tsG.terrain),
    'terrain restored deterministically from snapshot');

const htmlSrc3 = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const uiSrc3 = fs.readFileSync(path.join(src, 'ui.js'), 'utf8');
const rendererSrc3 = fs.readFileSync(path.join(src, 'renderer.js'), 'utf8');
assert(/id="terrainHud"/.test(htmlSrc3) && /src\/config\.js\?v=57/.test(htmlSrc3) &&
    /cycleAttackMode\(\)/.test(uiSrc3) && /drawTerrain\(ctx, game\)/.test(rendererSrc3),
    'terrain HUD, F cycling and terrain rendering wired');

console.log('SMOKE OK: damage / lifesteal / regen / magnet / cards / attack-interval / hp-growth / luck / characters / auto-attack / manual-melee / chase / scaling / spawn-pressure / pacing / floating-choice / milestones / quest / bonuses / chest-respawn / zones / zone-damage / keyboard / timed-stages / boss-excluded-clock / 10-boss-roster / 8-patterns / signature-builds / astral-meteors / element-three-choice / mobile-joystick / mobile-fullscreen / maps / reset / sprites / reaction-combo / boss-telegraph / dash-phasing / cursed-chest / pause-snapshot / sticker-monster-art / meta-codex-achievements / daily-seed / share-card / platform-adapter / spatial-hash / viewport-culling / ambient-halo / feedback-throttle / visibility-pause / room-cache / zero-alloc-targets / hud-dirty-check / fx-cap / projectile-cull / rule-relics / stage-pacts / mutations / snapshot-v2 / card-inc-fix / orb-rock-collision / melee-no-whiff / forms-and-terrain');
