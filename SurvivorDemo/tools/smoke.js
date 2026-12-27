/* 纯逻辑冒烟检查（非人工试玩数据）：node tools/smoke.js */
const fs = require('fs');
const path = require('path');

global.window = global;
const src = path.join(__dirname, '..', 'src');
for (const file of ['config.js', 'rng.js', 'types.js', 'engine.js', 'sprites.js']) {
    // eslint-disable-next-line no-eval
    eval(fs.readFileSync(path.join(src, file), 'utf8'));
}
SR.SFX = new Proxy({}, { get: function () { return function () {}; } });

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
assert(Object.keys(C.statMeta).length === 12,
    '8 base attributes plus lifesteal, regen, attack interval and magnet');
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
assert(C.spawn.minPlayerDistance >= 400 && C.player.dashCooldown >= 5,
    'farther spawn distance and fewer dashes');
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
assert(phases.filter(function (p) { return p === 'element'; }).length === 2, 'element chosen exactly at 5 and 15');
assert(phases.filter(function (p) { return p === 'fusion'; }).length === 2, 'fusion chosen exactly at 7 and 14');
assert(mile.elements.length === 2 && mile.fusions.length === 2, 'two elements and two fusions');
assert(mile.contract === true, 'single-spell contract unlocked at spell level 20');
assert(C.elements.choiceLevels.join(',') === '5,15' && C.fusion.levels.join(',') === '7,14',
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

// 8c. 五张地图难度递增 + 5 波 → 小 Boss → 5 波 → 大 Boss → 下一房 / 新地图 / 最终胜利
assert(C.dungeon.floors === 5 && C.dungeon.mapOrder.length === 5, 'five selectable maps');
assert(C.dungeon.wavesPerPhase === 5 && C.dungeon.roomsPerMap === 2, '5 waves per phase, 2 rooms per map');
for (let i = 1; i < C.dungeon.mapOrder.length; ++i) {
    assert(C.dungeon.themes[C.dungeon.mapOrder[i]].difficulty >
        C.dungeon.themes[C.dungeon.mapOrder[i - 1]].difficulty, 'map difficulty increases');
}
const flow = new SR.Game({ seed: 'wave-flow', characterId: 'reginald', themeId: 'hall' });
assert(flow.stage === 'waves' && flow.wave === 1, 'run starts with wave 1');
for (let w = 1; w <= C.dungeon.wavesPerPhase; ++w) {
    assert(flow.stage === 'waves' && flow.wave === w, 'first 5 waves progress');
    flow.enemies = [];
    flow.waveSpawned = flow.waveTarget;
    flow.advanceWave();
}
assert(flow.stage === 'mini_boss' && flow.boss.isMiniBoss && flow.zone.color === '#ffb04f',
    'mini boss spawns after 5 waves with distinct zone');
flow.boss.hp = 0;
flow.finishBoss();
assert(flow.stage === 'waves2' && flow.wave === 1 && !flow.boss, 'mini boss defeat starts second 5 waves');
for (let w = 1; w <= C.dungeon.wavesPerPhase; ++w) {
    assert(flow.stage === 'waves2' && flow.wave === w, 'second 5 waves progress');
    flow.enemies = [];
    flow.waveSpawned = flow.waveTarget;
    flow.advanceWave();
}
assert(flow.stage === 'boss' && !flow.boss.isMiniBoss && flow.zone.color === '#ff5d73',
    'big boss spawns after second 5 waves');
flow.boss.hp = 0;
flow.finishBoss();
assert(flow.phase === 'room_clear', 'big boss defeat clears room');
const hpBeforeNext = (flow.player.hp = 30);
flow.nextRoom();
assert(flow.roomInFloor === 2 && flow.player.hp > hpBeforeNext && flow.stage === 'waves',
    'nextRoom heals and starts next room');
flow.startBoss(false);
flow.boss.hp = 0;
flow.finishBoss();
assert(flow.phase === 'map_clear', 'finishing all rooms of a map opens next map');
flow.nextMap();
assert(flow.mapIndex === 1 && flow.map.name === '月影回廊' && flow.roomInFloor === 1 &&
    flow.mapDifficulty() > 1.0, 'nextMap refreshes a harder map');
const lastMap = new SR.Game({ seed: 'last-map', characterId: 'reginald', themeId: 'hall' });
lastMap.mapIndex = C.dungeon.floors - 1;
lastMap.floor = C.dungeon.floors;
lastMap.map = C.dungeon.themes[C.dungeon.mapOrder[lastMap.mapIndex]];
lastMap.roomInFloor = C.dungeon.roomsPerMap;
lastMap.startBoss(false);
lastMap.boss.hp = 0;
lastMap.finishBoss();
assert(lastMap.phase === 'victory_choice', 'defeating the last map big boss wins the game');

// 8d. Boss 领域内角色承伤，离开领域立即停止
assert(C.boss.zoneDamage > 0 && C.boss.zoneMiniDamage > 0 && C.boss.zoneDamageInterval > 0,
    'boss zone damage configured');
const zone = new SR.Game({ seed: 'zone-dmg', characterId: 'reginald', themeId: 'hall' });
zone.startBoss(false);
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
assert(/KeyW[\s\S]*?g\.input\.up/.test(uiSrc) && /KeyS[\s\S]*?g\.input\.down/.test(uiSrc) &&
    /KeyA[\s\S]*?g\.input\.left/.test(uiSrc) && /KeyD[\s\S]*?g\.input\.right/.test(uiSrc),
    'WASD keyboard mapping uses physical key codes');
assert(/code === 'Escape'[\s\S]*?togglePause\(\)/.test(uiSrc) &&
    /code === 'KeyP'[\s\S]*?togglePause\(\)/.test(uiSrc), 'Escape/P pause key bindings');
assert(/Digit\(\[1-4\]\)/.test(uiSrc) && /KeyF/.test(uiSrc) && /Tab/.test(uiSrc) &&
    /KeyC/.test(uiSrc) && /KeyE/.test(uiSrc) && /KeyM/.test(uiSrc),
    'shortcut keys F / Tab / C / E / M / 1-4 bound');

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
    while (steps++ < 4000 && g.phase !== 'result' && g.phase !== 'victory_choice') {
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
        else if (g.phase === 'room_clear') g.nextRoom();
        else if (g.phase === 'map_clear') g.nextMap();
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

console.log('SMOKE OK: damage / lifesteal / regen / magnet / cards / attack-interval / hp-growth / luck / characters / auto-attack / manual-melee / chase / scaling / spawn-pressure / pacing / floating-choice / milestones / quest / bonuses / chest-respawn / zones / zone-damage / keyboard / waves / mini-boss / big-boss / maps / reset / sprites');
