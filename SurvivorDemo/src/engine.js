/* 核心引擎：自动攻击、属性成长、卡牌抽取、元素融合、任务与局内增益 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const C = SR.CONFIG;
    const SNAPSHOT_KEY = 'sr_starlight_corridor_snapshot';
    const SNAPSHOT_VERSION = 2;
    const SNAPSHOT_SKIP = { rng: 1, onChange: 1, character: 1, theme: 1, map: 1, input: 1 };
    const SEPARATION_CELL = 80;      // 敌人分离空间哈希格宽（px）
    const SFX_REACTION_CD = 0.08;    // 范围连锁反应音效节流（秒）
    const REACTION_COMBO_CD = 0.18;  // 群体 AOE 反应连击冷却（秒），防止同帧灌水
    const FX_LIMIT = 180;            // 视觉特效上限，超出丢弃最旧
    const clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
    const dist = function (a, b) { return Math.hypot(a.x - b.x, a.y - b.y); };
    // 局外记录统一入口：图鉴走 SR.Meta，成就 / 统计 / 快照走 SR.Platform（零数值影响）
    const metaCodex = function (category, id, game) {
        if (!SR.Meta) return;
        const before = game ? SR.Meta.get().achievements.slice() : null;
        SR.Meta.recordCodex(category, id);
        SR.Meta.syncAchievements();
        if (game) {
            game.runAchievements = game.runAchievements || [];
            for (const a of SR.Meta.get().achievements) {
                if (before.indexOf(a) < 0 && game.runAchievements.indexOf(a) < 0) game.runAchievements.push(a);
            }
        }
    };
    const metaStat = function (name, value) {
        if (SR.Platform) SR.Platform.setStat(name, value);
    };

    class Game {
        constructor(options, onChange) {
            options = options || {};
            this.onChange = onChange || function () {};
            this.seedText = String(options.seed || '20261226');
            const mapId = options.themeId && C.dungeon.themes[options.themeId]
                ? options.themeId : C.dungeon.mapOrder[0];
            this.rng = SR.createRng(SR.hashSeed(this.seedText + '|' + (options.characterId || 'reginald')
                + '|' + mapId));
            // 开局变异不改变主 rng 派生与序列；随机变异由菜单用独立派生 RNG 决定
            this.mutation = options.mutation && C.mutations.some(function (m) { return m.id === options.mutation; })
                ? options.mutation : null;
            this.mutationBurnTimer = 0;
            this.character = C.characters.find(function (c) { return c.id === options.characterId; }) || C.characters[0];
            this.theme = C.dungeon.themes[mapId];
            this.map = this.theme;
            this.runAchievements = [];  // 本局新解锁成就（仅展示，零数值奖励）
            metaStat('mapStart:' + mapId, 1);

            this.stats = Object.assign({}, C.stats);
            const talent = this.character.talentStats || {};
            for (const key of Object.keys(talent)) this.stats[key] += talent[key];
            this.stats.critRate = clamp(this.stats.critRate, 0, C.stats.critRateCap);
            this.stats.signatureChar = this.character.id;
            this.magnetRadius = 0;          // 磁铁卡激活时的吸附半径
            this.stageIndex = 0;            // 当前关卡 0..2
            this.stageClock = 0;            // 累计非首领战用户游戏时间（秒）
            this.nextBossAt = C.progression.bossTimes[0];
            this.bossTime = 0;              // 当前首领战持续时间
            this.clearedBosses = 0;
            this.bossClearStep = 0;
            this.usedBossIds = [];
            this.signatureChoice = null;    // 已选角色专属流派卡（互斥）
            this.meteors = [];              // 星体砸落
            this.hazards = [];              // 冲击波 / 灼烧地面
            this.pendingBlasts = [];        // 延迟二段引爆

            this.attackMode = options.attackMode || this.character.attackType;
            // 角色专属三形态由菜单 / F 键传入 attackForm；未传时保留旧版通用武器映射
            const kit = C.characterKits[this.character.id] || {};
            this.attackForm = options.attackForm && kit[this.attackMode] === options.attackForm
                ? options.attackForm : null;
            this.spellLevel = 1;
            this.attackTimer = 0;
            this.swingCount = 0;
            this.elements = [];             // 3 级 / 10 级各选一次，共两次
            this.fusions = [];              // 6 级 / 12 级各融合一次，最多两次
            this.contract = false;
            this.relics = [];
            this.relicFlags = {};       // 规则型遗物 effect 标记，不借用 stat 字段污染属性卡面板
            this.xpOrbCount = 0;        // 拾取转化：经验球计数
            this.forcedCritCharges = 0; // 拾取转化：下次攻击必暴击次数
            this.stagePacts = [];       // 关间「星轨赌约」已选列表（命名避让 this.contract 单法术契约）
            this.stagePactChoices = [];
            this.pactSelected = true;   // 标准模式开局无待选赌约
            this.pactStep = 0;
            this.endlessPact = false;
            this.relicChoices = [];     // 诅咒免疫：2 件遗物二选一
            this.scrolls = [];
            this.cards = [];                // 已选属性卡

            const maxHp = Math.round(C.player.baseHp * this.character.hpMult);
            this.player = {
                x: C.canvas.roomWidth / 2, y: C.canvas.roomHeight * 0.72,
                radius: C.player.radius, hp: maxHp, maxHp: maxHp,
                level: 1, xp: 0, nextXp: SR.xpForLevel(1),
                aimAngle: -Math.PI / 2, moving: false, walkTime: 0, recoil: 0,
                hitFlash: 0, invuln: 0, dashTimer: 0, dashCd: 0, dashVx: 0, dashVy: 0,
            };

            this.input = {
                up: false, down: false, left: false, right: false,
                dash: false, pointerDown: false, aim: null, stickX: 0, stickY: 0,
            };
            this.autoAttack = true;             // 近战自动攻击开关；关闭后按鼠标左键定向攻击
            this.lifestealBudget = maxHp * C.stats.lifestealCardBudget; // 全局吸血累计上限 20% 最大生命
            this.lifestealHealed = 0;           // 已通过吸血回复的总量（用于面板展示）
            this.phase = 'playing';
            this.pendingChoices = [];   // 升级 / 元素 / 融合 / 任务奖励排队，点击右上角悬浮窗才进入选择页
            this.paused = false;
            this.upgradeChoices = [];
            this.upgradeContext = '';
            this.refreshLeft = 1;
            this.elementChoices = [];
            this.fusionChoices = [];

            this.mapIndex = Math.max(0, C.dungeon.mapOrder.indexOf(mapId));
            this.floor = this.mapIndex + 1;
            this.roomInFloor = 1;
            this.roomType = 'combat';
            this.stage = 'waves';               // waves -> boss（时间触发，首领战计时暂停）
            this.wave = 1;
            this.waveTimer = 0;
            this.waveSpawned = 0;
            this.waveTarget = 0;
            this.chestRespawn = 0;
            this.curseWavesLeft = 0;        // 诅咒宝箱剩余影响波数
            this.curseWaveMult = 1;         // 诅咒期间刷怪目标数倍率
            this.reactionCombo = 0;         // 元素反应连击数
            this.reactionComboTimer = 0;    // 连击倒计时（3.5 秒无新反应归零）
            this.reactionComboCd = 0;       // 连击计数冷却，防同帧群体反应灌水
            this.sfxReactionCd = 0;         // 反应音效节流，防连锁叠音
            this.reactionFlash = 0;         // 连击屏幕边缘高光剩余时长
            this.zoneDamageTimer = 0;
            this.inBossZone = false;
            this.roomTime = 0;
            this.runTime = 0;
            this.endlessCycle = 0;
            this.spawnAccumulator = 0;
            this.surge = null;
            this.surgeCooldown = 30 + this.rng.range(0, 12);
            this.banner = null;
            this.notice = null;

            this.enemies = [];
            this.projectiles = [];
            this.pickups = [];
            this.floats = [];
            this.fx = [];
            this.obstacles = [];
            this.terrain = [];              // 河道 / 熔岩 / 冰面 / 风道 / 祭坛等地形区域
            this.terrainHazardTimer = 0;
            this.groundType = null;
            this.slideVx = 0;
            this.slideVy = 0;
            this.portals = [];
            this.props = { chest: null, scroll: null, braziers: [], orb: null, orbGoal: null };
            this.zone = null;
            this.quest = null;
            this.boss = null;
            this.statsRuntime = {
                kills: 0, damageDealt: 0, damageTaken: 0, questsCompleted: 0,
                reactions: {}, conflicts: 0, sources: {}, recentTaken: [],
                bossType: '', bossPhase: 0, shieldBroken: false, enraged: false, causeOfDeath: '',
                maxReactionCombo: 0,
            };

            this.roomType = this.roomKindFor();
            this.enterRoom(this.roomType, true);
        }

        /* ---------- 房间与地形 ---------- */

        roomKindFor() {
            // 三个关卡依次提供任务、精英与纯战斗房奖励
            if (this.stageIndex === 0) return 'quest';
            if (this.stageIndex === 1) return 'elite';
            return 'combat';
        }

        mapDifficulty() {
            const stageMult = C.progression.stageDifficulty[Math.min(this.stageIndex, C.progression.stages - 1)];
            return this.map.difficulty * stageMult * (1 + this.endlessCycle * C.endless.difficultyPerCycle);
        }

        /* ---------- 星轨赌约 / 开局变异 / 规则型遗物读取点（仅在对应条件生效，标准模式全为恒等） ---------- */

        hasPact(id) { return this.stagePacts.indexOf(id) >= 0; }

        comboWindow() {
            return Math.max(1.5, C.elements.comboWindow - (this.hasPact('overload_element') ? 1 : 0));
        }

        upgradeCardCount() { return C.cards.choicesPerLevel + (this.hasPact('minimalism') ? 1 : 0); }

        cardDrawOptions() { return this.hasPact('minimalism') ? { maxInc: 0.29 } : null; }

        dashCooldownTotal() {
            let cd = C.player.dashCooldown;
            if (this.hasPact('fragile_ward')) cd -= 1.2;
            if (this.mutation === 'bullet_hell') cd -= 1.5;
            return Math.max(0.6, cd);
        }

        xpMultiplier() {
            return (this.hasPact('greedy_orbit') ? 1.3 : 1) * (this.mutation === 'swarm_surge' ? 1.35 : 1);
        }

        // 击败第 1、2 关 Boss（及无尽 Boss）后按主 rng 抽 2 条；UI 首次渲染关间面板时调用，不污染战斗随机序列
        ensureStagePactChoices() {
            if (this.phase !== 'boss_clear' || this.pactStep === this.clearedBosses) return;
            this.pactStep = this.clearedBosses;
            this.pactSelected = false;
            this.stagePactChoices = this.rng.shuffle(C.stagePacts.slice()).slice(0, 2);
        }

        chooseStagePact(id) {
            if (this.phase !== 'boss_clear' || this.pactSelected) return false;
            const pact = this.stagePactChoices.find(function (p) { return p.id === id; });
            if (!pact) return false;
            this.stagePacts.push(pact.id);
            this.pactSelected = true;
            this.stagePactChoices = [];
            if (pact.id === 'fragile_ward') {
                this.player.maxHp = Math.max(1, Math.round(this.player.maxHp * 0.85));
                this.player.hp = Math.min(this.player.hp, this.player.maxHp);
                this.lifestealBudget = Math.min(this.lifestealBudget,
                    this.player.maxHp * C.stats.lifestealCardBudget);
            }
            if (this.stagePacts.length >= 3) this.unlockMetaAchievement('three_pacts');
            this.setBanner('星轨赌约：' + pact.icon + ' ' + pact.name + ' · ' + pact.desc, 2.2);
            this.emit();
            return true;
        }

        countXpOrb() {
            if (!this.relicFlags.xp_convert) return;
            this.xpOrbCount++;
            if (this.xpOrbCount >= 10) {
                this.xpOrbCount -= 10;
                this.forcedCritCharges = Math.min(5, this.forcedCritCharges + 1);
                this.addFloat(this.player.x, this.player.y - 46, '必暴击就绪', '#ffd54f');
            }
        }

        enterRoom(type, initial) {
            this.theme = this.map;
            this.roomType = type;
            metaCodex('room', type, this);
            this.roomTime = 0;
            this.spawnAccumulator = 0;
            this.surge = null;
            this.enemies = [];
            this.projectiles = [];
            this.pickups = [];
            this.floats = [];
            this.fx = [];
            this.meteors = [];
            this.hazards = [];
            this.pendingBlasts = [];
            this.bossTime = 0;
            this.portals = [];
            this.boss = null;
            this.quest = null;
            this.props = { chest: null, scroll: null, braziers: [], orb: null, orbGoal: null };
            this.zone = null;
            this.chestRespawn = 0;
            this.buildObstacles();
            this.buildTerrain();

            const w = C.canvas.roomWidth;
            const h = C.canvas.roomHeight;
            const t = C.canvas.wallThickness;
            let px = w / 2;
            let py = h * 0.74;
            if (this.insideObstacle(px, py, this.player.radius + 6)) py = h * 0.86;
            this.player.x = px;
            this.player.y = py;
            this.player.dashTimer = 0;
            this.player.invuln = Math.max(this.player.invuln, 0.6);

            const cx = w / 2;
            const cy = h / 2;
            if (type === 'quest') {
                this.zone = { x: cx, y: cy, r: 235, type: 'quest', color: '#ffbe4f', label: '任务法阵' };
                this.setupQuest();
            } else if (type === 'elite') {
                this.zone = { x: cx, y: cy, r: 210, type: 'elite', color: '#b57cff', label: '精英领域' };
                this.spawnElite();
            }

            this.spawnChest();
            if (this.rng.chance(0.55)) {
                const spot = this.findFreeSpot(t + 100, w - t - 100, t + 100, h - t - 100, 24);
                if (spot) this.props.scroll = { x: spot.x, y: spot.y, radius: 18, taken: false, label: '增益卷轴' };
            }

            this.startPhase('waves');
            this.setBanner(this.map.name + ' · 关卡 ' + (this.stageIndex + 1) + '/' + C.progression.stages +
                ' · 第 1 波怪潮', 1.8);
            this.emit();
        }

        spawnChest() {
            const t = C.canvas.wallThickness;
            const w = C.canvas.roomWidth;
            const h = C.canvas.roomHeight;
            const spot = this.findFreeSpot(t + 100, w - t - 100, t + 100, h - t - 100, 28);
            if (!spot) return;
            // 沿用同一 mulberry32 流判定 25% 诅咒概率；回退指针保证既有首领 / 任务 / 卡牌 / 地图抽取不变
            const saved = this.rng.getState();
            const cursed = this.rng.chance(C.bonuses.cursedChestChance);
            this.rng.setState(saved);
            this.props.chest = {
                x: spot.x, y: spot.y, radius: 24, opened: false,
                cursed: cursed, label: cursed ? '诅咒宝箱' : '遗物宝箱',
            };
        }

        updateProps(dt) {
            if (this.props.chest || this.chestRespawn <= 0) return;
            this.chestRespawn -= dt;
            if (this.chestRespawn <= 0) {
                this.chestRespawn = 0;
                this.spawnChest();
                this.setBanner('遗物宝箱已重新刷新', 1.4);
                this.emit();
            }
        }

        startPhase(stage) {
            this.stage = stage;
            this.wave = 1;
            this.startWave();
        }

        startWave() {
            this.waveTimer = 0;
            this.waveSpawned = 0;
            this.spawnAccumulator = 0;
            const curseMult = this.curseWavesLeft > 0 ? this.curseWaveMult : 1;
            const pactWaveMult = this.hasPact('greedy_orbit') ? 1.2 : 1;
            this.waveTarget = Math.min(C.progression.waveTargetCap,
                Math.max(4, Math.round((4 + this.wave * C.progression.waveTargetGrowth) *
                    this.map.waveMult * (1 + this.endlessCycle * 0.2) * curseMult * pactWaveMult)));
            if (this.curseWavesLeft > 0) this.curseWavesLeft--;
            this.setBanner('第 ' + this.wave + ' 波怪潮' +
                (curseMult > 1 ? ' · 诅咒 +' + Math.round((curseMult - 1) * 100) + '%' : '') +
                ' · 下一首领 ' + this.bossCountdownText(), 1.4);
        }

        bossCountdownText() {
            if (this.boss) return '首领战中（计时暂停）';
            if (this.clearedBosses >= C.progression.stages && !this.endlessMode) return '已通关';
            if (this.usedBossIds.length >= C.boss.roster.length) return '首领已全部登场';
            const left = Math.max(0, this.nextBossAt - this.stageClock);
            const m = Math.floor(left / 60);
            const s = Math.floor(left % 60);
            return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
        }

        updateWaves(dt) {
            if (this.phase !== 'playing' || this.boss) return;
            this.waveTimer += dt;
            const rate = C.spawn.waveSpawnRate * this.map.waveMult;
            this.spawnAccumulator += rate * dt;
            while (this.spawnAccumulator >= 1 && this.waveSpawned < this.waveTarget) {
                this.spawnAccumulator -= 1;
                if (this.enemies.length >= C.spawn.maxOnScreen) break;
                const elite = this.wave % 5 === 0 && this.rng.chance(0.14);
                if (this.spawnEnemyFromEdge(this.pickEnemyType(), elite)) this.waveSpawned++;
            }
            if (this.waveSpawned >= this.waveTarget &&
                (this.enemies.length === 0 || this.waveTimer >= C.spawn.waveDurationCap)) {
                this.advanceWave();
            }
        }

        advanceWave() {
            this.wave++;
            this.startWave();
        }

        buildObstacles() {
            const w = C.canvas.roomWidth;
            const h = C.canvas.roomHeight;
            const t = C.canvas.wallThickness;
            const mapTemplates = {
                hall: ['中央双岩', '三石鼎立', '双柱错岩'],
                corridor: ['中轴岩壁', '石门双柱', '双柱错岩'],
                forge: ['石门双柱', '中轴岩壁'],
                frost: ['错落石群', '斜列碎石', '三石鼎立'],
                sanctum: ['四石拱卫', '三石鼎立', '中央双岩'],
            };
            const pool = C.dungeon.templates.filter((t) => {
                return (mapTemplates[this.map.id] || []).indexOf(t.name) >= 0;
            });
            const tpl = this.rng.pick(pool.length ? pool : C.dungeon.templates);
            const scale = this.theme.pillarScale;
            const rocks = tpl.rects.map((r) => {
                const rw = r[2] * w * scale;
                const rh = r[3] * h * scale;
                return {
                    x: r[0] * w - rw / 2,
                    y: r[1] * h - rh / 2,
                    w: rw, h: rh, name: tpl.name,
                };
            });

            // 在扩大后的石厅内按 4x3 分区散布外围岩石，保证每房多块石头且留出通道
            const target = rocks.length + (this.theme.peripheralRocks || 10);
            const cells = this.rng.shuffle([
                [0, 0], [1, 0], [2, 0], [3, 0],
                [0, 1], [1, 1], [2, 1], [3, 1],
                [0, 2], [1, 2], [2, 2], [3, 2],
            ]);
            const tryPlace = (cx, cy) => {
                const rw = this.rng.range(70, 135);
                const rh = this.rng.range(65, 130);
                const x = clamp(cx - rw / 2, t + 80, w - t - rw - 80);
                const y = clamp(cy - rh / 2, t + 80, h - t - rh - 80);
                const mx = x + rw / 2;
                const my = y + rh / 2;
                if (Math.hypot(mx - w / 2, my - h * 0.76) < 220) return false; // 出生区
                if (Math.hypot(mx - w * 0.36, my - h * 0.24) < 130) return false; // 传送门位
                if (Math.hypot(mx - w * 0.64, my - h * 0.24) < 130) return false;
                for (const r of rocks) {
                    if (x < r.x + r.w + 60 && x + rw + 60 > r.x &&
                        y < r.y + r.h + 60 && y + rh + 60 > r.y) return false;
                }
                rocks.push({ x: x, y: y, w: rw, h: rh, name: '散落岩石' });
                return true;
            };
            for (const cell of cells) {
                if (rocks.length >= target) break;
                const cx = t + (cell[0] + 0.5) * (w - 2 * t) / 4 + this.rng.range(-70, 70);
                const cy = t + (cell[1] + 0.5) * (h - 2 * t) / 3 + this.rng.range(-60, 60);
                tryPlace(cx, cy);
            }
            // 若分区受避让限制导致石块偏少，再随机补足到至少 10 块
            let tries = 0;
            while (rocks.length < 10 && tries++ < 120) {
                tryPlace(this.rng.range(t + 140, w - t - 140), this.rng.range(t + 140, h - t - 140));
            }
            this.obstacles = rocks;
        }

        /* 地形使用独立派生 RNG 生成，不消耗主 rng，同种子 / 同地图 / 同房间完全可复现 */
        buildTerrain() {
            const defs = C.terrain.types;
            const cfg = C.terrain.themes[this.theme.id] || C.terrain.themes.hall;
            const trng = SR.createRng(SR.hashSeed(this.seedText + '|terrain|' + this.theme.id + '|' +
                this.stageIndex + '|' + this.roomInFloor + '|' + this.roomType));
            const w = C.canvas.roomWidth;
            const h = C.canvas.roomHeight;
            const t = C.canvas.wallThickness;
            const patches = [];
            const riverType = defs[cfg.river] ? cfg.river : 'river';
            const horizontal = trng.chance(0.5);
            const base = horizontal ? h * trng.range(0.36, 0.54) : w * trng.range(0.36, 0.54);
            const phase = trng.range(0, Math.PI * 2);
            const amp = trng.range(35, 68);
            const radius = 88;
            const points = [];
            const steps = horizontal ? 22 : 16;
            for (let i = 0; i <= steps; ++i) {
                const f = i / steps;
                const wave = Math.sin(f * Math.PI * 2 + phase) * amp;
                points.push(horizontal
                    ? { x: t + f * (w - 2 * t), y: clamp(base + wave, t + 120, h - t - 120) }
                    : { x: clamp(base + wave, t + 120, w - t - 120), y: t + f * (h - 2 * t) });
            }
            const flowSpeed = defs[riverType].flow || 60;
            const dir = trng.chance(0.5) ? 1 : -1;
            patches.push({
                kind: 'river', type: riverType, points: points, radius: radius,
                flowX: horizontal ? dir * flowSpeed : 0,
                flowY: horizontal ? 0 : dir * flowSpeed,
            });

            const freeForPatch = (x, y, r) => {
                if (Math.hypot(x - w / 2, y - h * 0.74) < r + 95) return false; // 出生区
                if (this.insideObstacle(x, y, r + 12)) return false;
                return true;
            };
            for (const extra of cfg.extras || []) {
                if (!defs[extra]) continue;
                if (extra === 'wind') {
                    // 两条顺风风道，流向与主河道垂直，提供位移博弈
                    for (let i = 0; i < 2; ++i) {
                        const vertical = horizontal;
                        const rw = vertical ? 96 : 310;
                        const rh = vertical ? 310 : 96;
                        const x = vertical
                            ? (i === 0 ? w * 0.16 : w * 0.78) - rw / 2
                            : w * (i === 0 ? 0.20 : 0.68) - rw / 2;
                        const y = vertical
                            ? h * (i === 0 ? 0.20 : 0.62) - rh / 2
                            : (i === 0 ? h * 0.14 : h * 0.78) - rh / 2;
                        const cx = clamp(x + rw / 2, t + 60, w - t - 60);
                        const cy = clamp(y + rh / 2, t + 60, h - t - 60);
                        if (!this.insideObstacle(cx, cy, 60)) {
                            const sign = i === 0 ? 1 : -1;
                            patches.push({ kind: 'zone', shape: 'rect', type: extra,
                                x: clamp(x, t + 20, w - t - rw - 20),
                                y: clamp(y, t + 20, h - t - rh - 20),
                                w: rw, h: rh,
                                flowX: vertical ? 0 : sign * defs[extra].flow,
                                flowY: vertical ? sign * defs[extra].flow : 0 });
                        }
                    }
                } else {
                    const count = extra === 'altar' ? 2 : 3;
                    for (let i = 0; i < count; ++i) {
                        const r = extra === 'altar' ? 92 : trng.range(85, 112);
                        let placed = null;
                        for (let tries = 0; tries < 24; ++tries) {
                            const x = trng.range(t + 140, w - t - 140);
                            const y = trng.range(t + 140, h - t - 140);
                            if (!freeForPatch(x, y, r)) continue;
                            placed = { x: x, y: y };
                            break;
                        }
                        if (placed) patches.push({ kind: 'zone', shape: 'circle', type: extra,
                            x: placed.x, y: placed.y, r: r });
                    }
                }
            }
            this.terrain = patches;
            this.groundType = null;
            this.slideVx = 0;
            this.slideVy = 0;
            this.terrainHazardTimer = 0;
        }

        terrainAt(x, y) {
            const patches = this.terrain || [];
            for (let i = patches.length - 1; i >= 0; --i) {
                const p = patches[i];
                if (p.kind === 'river') {
                    for (let j = 0; j < p.points.length; ++j) {
                        if (Math.hypot(x - p.points[j].x, y - p.points[j].y) <= p.radius) return p;
                    }
                } else if (p.shape === 'circle') {
                    if (Math.hypot(x - p.x, y - p.y) <= p.r) return p;
                } else if (p.shape === 'rect') {
                    if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) return p;
                }
            }
            return null;
        }

        updateTerrain(dt) {
            const p = this.player;
            const pg = this.terrainAt(p.x, p.y);
            const pdf = pg ? C.terrain.types[pg.type] : null;
            this.groundType = pdf ? pg.type : null;
            this.terrainHazardTimer = (this.terrainHazardTimer || 0) + dt;
            const tick = C.terrain.mechanics.hazardTickInterval;
            if (this.terrainHazardTimer < tick) return;
            this.terrainHazardTimer -= tick;
            if (pdf && pdf.dps) this.applyDamageToPlayer(pdf.dps * tick, pdf.name);
            for (const e of this.enemies) {
                if (e.hp <= 0) continue;
                const eg = this.terrainAt(e.x, e.y);
                const edef = eg ? C.terrain.types[eg.type] : null;
                if (edef && edef.dps) this.damageEnemy(e, edef.dps * tick, edef.name, null, false, true);
            }
        }

        findFreeSpot(x1, x2, y1, y2, radius) {
            for (let i = 0; i < 60; ++i) {
                const x = this.rng.range(x1, x2);
                const y = this.rng.range(y1, y2);
                if (Math.hypot(x - this.player.x, y - this.player.y) < 180) continue;
                if (this.insideObstacle(x, y, radius + 8)) continue;
                return { x: x, y: y };
            }
            return null;
        }

        /* 进入下一关：角色属性、卡牌、等级与怪物随时间成长全部保留，仅提升关卡难度 */
        nextStage() {
            if (this.phase !== 'boss_clear') return;
            if (this.pactStep === this.clearedBosses && !this.pactSelected) return;
            if (this.endlessPact && this.clearedBosses >= C.progression.stages) {
                this.continueEndless();
                return;
            }
            if (this.clearedBosses >= C.progression.stages) return;
            this.stageIndex++;
            this.roomInFloor = Math.min(C.dungeon.roomsPerMap, this.stageIndex + 1);
            this.player.hp = Math.min(this.player.maxHp,
                this.player.hp + Math.round(this.player.maxHp * 0.15));
            this.phase = 'playing';
            this.roomType = this.roomKindFor();
            this.enterRoom(this.roomType, false);
            this.setBanner('第 ' + (this.stageIndex + 1) + '/' + C.progression.stages +
                ' 关 · 属性保留，怪物强度 ×' + this.mapDifficulty().toFixed(2), 2.6);
            this.emit();
        }

        /* ---------- 任务（替代随机事件） ---------- */

        setupQuest(def) {
            def = def || this.rng.pick(C.quests);
            this.quest = {
                def: def, progress: 0, done: false, timeLeft: def.duration || 0,
                label: def.goal,
            };
            this.props.braziers = [];
            this.props.orb = null;
            this.props.orbGoal = null;
            if (!this.zone) {
                this.zone = { x: C.canvas.roomWidth / 2, y: C.canvas.roomHeight / 2,
                    r: 235, type: 'quest', color: '#ffbe4f', label: '任务法阵' };
            }
            const cx = this.zone.x;
            const cy = this.zone.y;
            if (def.type === 'brazier') {
                const offsets = [[-130, -90], [130, -90], [0, 125], [-150, 80], [150, 80],
                    [-120, 130], [120, 130], [0, -150], [-190, 0], [190, 0]];
                for (const o of offsets) {
                    if (this.props.braziers.length >= def.target) break;
                    const x = cx + o[0];
                    const y = cy + o[1];
                    if (this.insideObstacle(x, y, 26)) continue; // 火盆不出生在石头内
                    this.props.braziers.push({ x: x, y: y, radius: 20, lit: false });
                }
                while (this.props.braziers.length < def.target) {
                    const s = offsets[this.props.braziers.length % offsets.length];
                    this.props.braziers.push({ x: cx + s[0], y: cy + s[1], radius: 20, lit: false });
                }
            } else if (def.type === 'orb') {
                // 光球起点 / 目标圈及两者连线均避开石头，避免任务道具卡进岩石
                const offsets = [[-150, 110], [150, -110], [-190, -120], [190, 120],
                    [-210, 0], [210, 0], [0, 210], [0, -210], [-150, -150], [150, 150],
                    [-230, 110], [230, -110], [-110, 190], [110, -190]];
                let start = null;
                let goal = null;
                for (const a of offsets) {
                    const sx = cx + a[0];
                    const sy = cy + a[1];
                    if (this.insideObstacle(sx, sy, 26)) continue;
                    for (const b of offsets) {
                        const gx = cx + b[0];
                        const gy = cy + b[1];
                        if (Math.hypot(gx - sx, gy - sy) < 220) continue;
                        if (this.insideObstacle(gx, gy, 46)) continue;
                        if (!this.segmentClearOfObstacles(sx, sy, gx, gy, 26)) continue;
                        start = { x: sx, y: sy };
                        goal = { x: gx, y: gy };
                        break;
                    }
                    if (start) break;
                }
                if (!start) {
                    start = { x: cx - 150, y: cy + 110 };
                    goal = { x: cx + 150, y: cy - 110 };
                }
                this.props.orb = { x: start.x, y: start.y, vx: 0, vy: 0, radius: 20 };
                this.props.orbGoal = { x: goal.x, y: goal.y, radius: 42 };
            }
            this.setBanner('📜 任务：' + def.name + ' · ' + def.goal, 2.4);
        }

        updateQuest(dt) {
            const q = this.quest;
            if (!q || q.done) return;
            const def = q.def;
            if (def.type === 'survive') {
                q.timeLeft = Math.max(0, q.timeLeft - dt);
                q.progress = Math.round(def.duration - q.timeLeft);
                if (q.timeLeft <= 0) q.progress = def.duration;
            } else if (def.type === 'brazier') {
                q.progress = this.props.braziers.filter(function (b) { return b.lit; }).length;
            } else if (def.type === 'orb') {
                q.progress = this.props.orbGoal && this.props.orbGoal.reached ? 1 : 0;
            }
            if (q.progress >= (def.target || def.duration)) this.completeQuest();
        }

        completeQuest() {
            if (!this.quest || this.quest.done) return;
            this.quest.done = true;
            this.statsRuntime.questsCompleted++;
            this.setBanner('任务完成！获得额外一次卡牌选择', 2.2);
            this.addFloat(this.player.x, this.player.y - 40, '任务完成 · 额外抽卡', '#ffd54f');
            this.pendingChoices.push({ type: 'upgrade', context: 'quest' });
            this.emit();
        }

        /* ---------- 首领：十选不重复 + 8 种随机攻击方式 ---------- */

        pickBossTemplate() {
            const pool = C.boss.roster.filter((t) => this.usedBossIds.indexOf(t.id) < 0);
            if (!pool.length) return null;
            const t = this.rng.pick(pool);
            this.usedBossIds.push(t.id);
            return t;
        }

        startBoss() {
            const t = this.pickBossTemplate();
            if (!t) return;
            metaCodex('boss', t.id, this);
            this.stage = 'boss';
            this.bossTime = 0;
            this.enemies = [];
            this.statsRuntime.bossType = t.name;
            const stageMult = C.progression.stageDifficulty[Math.min(this.stageIndex, C.progression.stages - 1)];
            const timeHp = 1 + this.runTime / 60 * C.scaling.hpPerMinute;
            const hpMult = C.boss.baseHpScale * stageMult * this.map.bossHpMult *
                timeHp * (1 + this.endlessCycle * C.endless.bossHpPerCycle) *
                (this.mutation === 'element_boon' ? 1.25 : 1);
            const damageScale = this.map.bossDamageMult * stageMult *
                (1 + this.endlessCycle * C.endless.difficultyPerCycle);
            const maxHp = Math.round(t.hp * hpMult);
            const cx = C.canvas.roomWidth / 2;
            const cy = C.canvas.roomHeight / 2;
            this.zone = { x: cx, y: cy, r: 320, type: 'boss', color: t.color, label: t.name + ' 结界' };
            SR.SFX && SR.SFX.bossSpawn && SR.SFX.bossSpawn();
            this.boss = {
                isBoss: true, template: t, x: cx, y: cy - 120, radius: t.radius,
                hp: maxHp, maxHp: maxHp, damageScale: damageScale,
                shield: Math.round((t.shield || 0) * hpMult),
                maxShield: Math.round((t.shield || 0) * hpMult),
                phase: 1, enraged: false, attackTimer: 1.4,
                spiralAngle: 0, chargeTimer: 0, chargeVx: 0, chargeVy: 0,
                beamTimer: 0, beamAngle: 0, lastPattern: null, pattern: null, telegraph: null,
                brokenTimer: 0, drDownTimer: 0, facing: Math.PI / 2,
                status: this.makeStatus(), hitFlash: 0,
            };
            this.setBanner('♛ 首领 ' + t.name + ' · ' + t.mechanic, 2.6);
            this.emit();
        }

        updateBoss(dt) {
            const b = this.boss;
            if (!b) return;
            const t = b.template;
            b.hitFlash = Math.max(0, b.hitFlash - dt);
            b.brokenTimer = Math.max(0, b.brokenTimer - dt);
            b.drDownTimer = Math.max(0, b.drDownTimer - dt);
            if (b.maxShield > 0 && b.brokenTimer <= 0 && b.shield < b.maxShield) {
                b.shield = Math.min(b.maxShield, b.shield + (t.shieldRegen || 8) * dt);
            }
            if (!b.enraged && this.bossTime >= C.boss.enrageTime) {
                b.enraged = true;
                this.statsRuntime.enraged = true;
                this.setBanner('首领狂暴！', 1.8);
            }
            if (b.phase === 1 &&
                (this.bossTime >= C.boss.phase2Time || b.hp / b.maxHp <= (t.phase2HpRatio || 0.5))) {
                b.phase = 2;
                this.statsRuntime.bossPhase = 2;
                this.setBanner('首领进入阶段 2', 1.8);
            }

            const angle = Math.atan2(this.player.y - b.y, this.player.x - b.x);
            b.facing = angle;
            const speed = t.speed * (b.enraged ? 1.22 : 1);
            const d = dist(b, this.player);
            if (b.chargeTimer > 0) {
                b.chargeTimer -= dt;
                b.x += b.chargeVx * dt;
                b.y += b.chargeVy * dt;
                this.collideObstacles(b, b.radius);
                this.clampToRoom(b, b.radius);
            } else if (d > b.radius + this.player.radius + 26) {
                b.x += Math.cos(angle) * speed * dt;
                b.y += Math.sin(angle) * speed * dt;
                this.collideObstacles(b, b.radius);
                this.clampToRoom(b, b.radius);
            } else {
                this.applyDamageToPlayer(Math.round((t.damage || 11) * (b.damageScale || 1)), t.name);
            }

            if (b.beamTimer > 0) {
                b.beamTimer -= dt;
                if (b.beamTimer <= 1.0) {
                    const dx = this.player.x - b.x;
                    const dy = this.player.y - b.y;
                    const proj = dx * Math.cos(b.beamAngle) + dy * Math.sin(b.beamAngle);
                    const perp = Math.abs(-dx * Math.sin(b.beamAngle) + dy * Math.cos(b.beamAngle));
                    if (proj > 0 && proj < 900 && perp < 26 + this.player.radius) {
                        this.applyDamageToPlayer(Math.round(12 * (b.damageScale || 1)), t.name + '·射线');
                    }
                }
            }

            const rate = (b.enraged ? C.boss.enrageAttackSpeedMult : 1) * (b.phase === 2 ? 1.2 : 1);
            b.attackRate = rate;
            // 预警阶段只显示地面轮廓，不释放该招式、不造成该招式伤害
            if (b.telegraph) {
                b.telegraph.timer -= dt;
                if (b.telegraph.timer <= 0) {
                    const pending = b.telegraph;
                    b.telegraph = null;
                    this.bossAttackPattern(b, pending.pattern, pending.angle);
                }
            } else {
                b.attackTimer -= dt * rate;
                if (b.attackTimer <= 0) {
                    b.attackTimer = t.attackInterval * (b.phase === 2 ? 0.92 : 1);
                    this.bossAttack(b);
                }
            }
            this.updateBossZone(dt);
        }

        /* Boss 领域内角色持续承伤，离开领域即停止 */
        updateBossZone(dt) {
            const inZone = !!(this.zone && this.zone.type === 'boss' && this.boss &&
                dist(this.player, this.zone) <= this.zone.r);
            this.inBossZone = inZone;
            if (!inZone) {
                this.zoneDamageTimer = Math.min(this.zoneDamageTimer, 0.25);
                return;
            }
            this.zoneDamageTimer -= dt;
            if (this.zoneDamageTimer <= 0) {
                this.zoneDamageTimer = C.boss.zoneDamageInterval;
                this.applyDamageToPlayer(Math.round(C.boss.zoneDamage * (this.boss.damageScale || 1)),
                    'BOSS 领域灼烧');
                this.addFloat(this.player.x, this.player.y - 42, '领域灼烧', '#ff6b81');
            }
        }

        bossAttack(b) {
            const pool = b.template.attacks || ['ring'];
            const choices = pool.length > 1 ? pool.filter(function (p) { return p !== b.lastPattern; }) : pool;
            const pattern = this.rng.pick(choices);
            b.lastPattern = pattern;
            b.pattern = pattern;
            // 统一预警：方向在预警开始时锁定，玩家可提前观察并走位
            b.telegraph = {
                pattern: pattern,
                timer: C.boss.telegraphTime,
                max: C.boss.telegraphTime,
                angle: Math.atan2(this.player.y - b.y, this.player.x - b.x),
            };
        }

        bossAttackPattern(b, pattern, telegraphAngle) {
            const t = b.template;
            const dmg = Math.round(8 * (b.damageScale || 1));
            const base = telegraphAngle === undefined
                ? Math.atan2(this.player.y - b.y, this.player.x - b.x) : telegraphAngle;
            if (pattern === 'ring') {
                const n = b.phase === 2 ? 16 : 12;
                for (let i = 0; i < n; ++i) {
                    if (i === Math.floor(n / 2)) continue; // 留出可穿行缺口
                    const a = base + (i / n) * Math.PI * 2;
                    this.spawnEnemyProjectile(b.x, b.y, b.x + Math.cos(a) * 100,
                        b.y + Math.sin(a) * 100, 170, dmg, t.color, false);
                }
            } else if (pattern === 'spiral') {
                for (let i = 0; i < 6; ++i) {
                    const a = b.spiralAngle + (i / 6) * Math.PI * 2;
                    this.spawnEnemyProjectile(b.x, b.y, b.x + Math.cos(a) * 100,
                        b.y + Math.sin(a) * 100, 150, dmg, t.color, false);
                }
                b.spiralAngle += 0.55;
            } else if (pattern === 'homing') {
                const n = b.phase === 2 ? 5 : 3;
                for (let i = 0; i < n; ++i) {
                    this.spawnEnemyProjectile(b.x, b.y, this.player.x + (i - (n - 1) / 2) * 70,
                        this.player.y, 175, Math.round(9 * (b.damageScale || 1)), '#ff7a59', true);
                }
            } else if (pattern === 'charge') {
                b.chargeTimer = 0.55;
                b.chargeVx = Math.cos(base) * 480;
                b.chargeVy = Math.sin(base) * 480;
                this.addFx({ type: 'ring', x: b.x, y: b.y, r: b.radius * 2,
                    color: t.color, life: 0.3, maxLife: 0.3 });
                this.addFloat(b.x, b.y - b.radius - 16, '蓄力冲撞', t.color);
            } else if (pattern === 'summon') {
                const types = this.runTime > 110 ? ['slime', 'archer', 'charger'] : ['slime'];
                for (let i = 0; i < 3; ++i) {
                    this.spawnEnemyFromEdge(this.rng.pick(types));
                }
                this.addFloat(b.x, b.y - b.radius - 16, '召唤援军', '#ffd54f');
            } else if (pattern === 'shockwave') {
                this.hazards.push({ type: 'shockwave', x: b.x, y: b.y, r: b.radius,
                    maxR: 280, speed: 320, hit: false,
                    damage: Math.round(12 * (b.damageScale || 1)), source: t.name + '·震波', color: t.color });
                this.addFloat(b.x, b.y - b.radius - 16, '扩散震波', t.color);
            } else if (pattern === 'beam') {
                b.beamTimer = 1.6;
                b.beamAngle = base;
                this.addFloat(b.x, b.y - b.radius - 16, '扫射射线', t.color);
            } else if (pattern === 'shield') {
                b.shield = Math.min(Math.max(b.maxShield, Math.round(b.maxHp * 0.2)),
                    b.shield + Math.round(b.maxHp * 0.18));
                b.maxShield = Math.max(b.maxShield, b.shield);
                b.brokenTimer = 0;
                this.addFx({ type: 'ring', x: b.x, y: b.y, r: b.radius * 2.5,
                    color: '#5cc8ff', life: 0.4, maxLife: 0.4 });
                this.addFloat(b.x, b.y - b.radius - 16, '护盾加固', '#5cc8ff');
            }
        }

        updateHazards(dt) {
            const p = this.player;
            for (const h of this.hazards) {
                if (h.type === 'shockwave') {
                    h.r += h.speed * dt;
                    if (h.friendly) {
                        h.hitSet = h.hitSet || [];
                        this.forEachTarget((e) => {
                            if (h.hitSet.indexOf(e) >= 0) return;
                            const d = dist(e, h);
                            if (d <= h.r && d >= Math.max(0, h.r - 45)) {
                                h.hitSet.push(e);
                                this.damageEnemy(e, h.damage, h.source, null, false);
                            }
                        });
                    } else if (!h.hit && dist(p, h) <= h.r && dist(p, h) >= Math.max(0, h.r - 45)) {
                        h.hit = true;
                        this.applyDamageToPlayer(h.damage, h.source);
                    }
                } else if (h.type === 'sun_field') {
                    h.timeLeft -= dt;
                    h.tick -= dt;
                    if (h.tick <= 0) {
                        h.tick = 0.45;
                        this.forEachTarget((e) => {
                            if (dist(e, h) <= h.r + e.radius) {
                                if (h.element === 'fire' && this.relicFlags.ember_core) {
                                    e.status.fire = C.elements.duration;
                                }
                                const hit = this.computeHitDamage(false, e);
                                this.damageEnemy(e, hit.value * (h.damageMult || 0.45),
                                    h.element === 'fire' ? '余烬火格' : '日冕灼场', h.element, hit.crit);
                            }
                        });
                    }
                }
            }
            this.hazards = this.hazards.filter(function (h) {
                return h.type === 'shockwave' ? h.r < h.maxR : h.timeLeft > 0;
            });
        }

        finishBoss() {
            if (!this.boss) return;
            const name = this.boss.template.name;
            const bossId = this.boss.template.id;
            this.boss = null;
            this.zone = null;
            this.enemies = [];
            this.projectiles = this.projectiles.filter(function (p) { return p.friendly; });
            this.clearedBosses++;
            this.bossClearStep = this.clearedBosses;
            this.unlockMetaAchievement('first_blood');
            metaStat('bossFirstKill:' + bossId, 1);
            if (this.curseWavesLeft > 0) this.unlockMetaAchievement('curse_survivor');
            if (this.clearedBosses >= C.progression.stages) this.unlockMetaAchievement('three_bosses');
            if (this.clearedBosses < C.progression.stages) {
                this.nextBossAt = C.progression.bossTimes[this.clearedBosses];
            } else {
                this.nextBossAt = this.stageClock + C.progression.endlessBossInterval;
            }
            this.gainXp(140 * (1 + this.stageIndex) * (1 + this.endlessCycle * C.endless.difficultyPerCycle));
            this.setBanner('♛ 首领「' + name + '」已击败！', 2.4);
            if (this.clearedBosses >= C.progression.stages && !this.endlessMode) {
                this.phase = 'victory_choice';
                this.statsRuntime.causeOfDeath = '主动结算通关';
            } else {
                this.phase = 'boss_clear';
                this.endlessPact = !!this.endlessMode;
            }
            this.emit();
        }

        checkBossSchedule() {
            if (this.boss || this.phase !== 'playing') return;
            if (this.stageClock < this.nextBossAt) return;
            if (this.clearedBosses < C.progression.stages || this.endlessMode) this.startBoss();
        }

        continueEndless() {
            this.endlessMode = true;
            this.endlessPact = false;
            this.endlessCycle++;
            this.phase = 'playing';
            this.nextBossAt = this.stageClock + C.progression.endlessBossInterval;
            this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.round(this.player.maxHp * 0.15));
            this.zone = null;
            this.enemies = [];
            this.stage = 'waves';
            this.wave++;
            this.startWave();
            this.setBanner('无尽轮回第 ' + this.endlessCycle + ' 轮 · 难度 ×' +
                this.endlessDifficulty().toFixed(2), 2.4);
            this.emit();
        }

        endlessDifficulty() {
            return 1 + this.endlessCycle * C.endless.difficultyPerCycle;
        }

        /* ---------- 敌人生成与随时间成长 ---------- */

        makeStatus() {
            return { fire: 0, ice: 0, lightning: 0, acidStacks: 0, vulnerable: 0 };
        }

        timeScale() {
            const m = this.runTime / 60;
            const diff = this.mapDifficulty();
            return {
                hp: (1 + C.scaling.hpPerMinute * m) * diff,
                speed: Math.min(C.scaling.speedCap, 1 + C.scaling.speedPerMinute * m) * (1 + (diff - 1) * 0.35),
                damage: (Math.min(C.scaling.damageCap, 1 + C.scaling.damagePerMinute * m)) * diff,
            };
        }

        availableEnemyTypes() {
            const list = ['slime'];
            if (this.runTime >= C.enemies.timeUnlock.archer || this.mapIndex >= 3) list.push('archer');
            if (this.runTime >= C.enemies.timeUnlock.charger || this.mapIndex >= 2) list.push('charger');
            return list;
        }

        pickEnemyType() {
            const roll = this.rng.next();
            const ranged = C.spawn.rangedRatio + this.map.rangedBias;
            const charger = this.map.chargerBias;
            if (roll < ranged && this.availableEnemyTypes().indexOf('archer') >= 0) return 'archer';
            if (roll < ranged + charger && this.availableEnemyTypes().indexOf('charger') >= 0) return 'charger';
            return this.rng.pick(this.availableEnemyTypes());
        }

        spawnRate() {
            const s = C.spawn;
            let rate = s.baseRate + s.ratePerMinute * Math.floor(this.runTime / 60);
            rate = Math.min(s.maxRate, rate) * (1 + this.endlessCycle * C.endless.spawnRatePerCycle);
            if (this.surge) rate *= s.surgeMultiplier;
            if (this.mutation === 'swarm_surge') rate *= 1.35;
            return rate;
        }

        spawnEnemyFromEdge(type, isElite, affix) {
            const t = C.canvas.wallThickness + 30;
            const w = C.canvas.roomWidth;
            const h = C.canvas.roomHeight;
            let pos = null;
            for (let i = 0; i < 60; ++i) {
                const side = Math.floor(this.rng.next() * 4);
                const x = side === 0 ? t : side === 1 ? w - t : this.rng.range(t, w - t);
                const y = side === 2 ? t : side === 3 ? h - t : this.rng.range(t, h - t);
                if (Math.hypot(x - this.player.x, y - this.player.y) < C.spawn.minPlayerDistance) continue;
                if (this.insideObstacle(x, y, 16)) continue;
                pos = { x: x, y: y };
                break;
            }
            if (!pos) return null;
            return this.spawnEnemy(type, pos, isElite, affix);
        }

        spawnEnemy(type, pos, isElite, affix) {
            const def = C.enemies[type];
            if (!def) return null;
            metaCodex('enemy', type);
            const sc = this.timeScale();
            const elite = !!isElite;
            const em = elite ? C.enemies.elite : {};
            const resolvedAffix = affix || (elite ? this.rng.pick(C.enemies.affixes) : '');
            if (elite) metaCodex('affix', resolvedAffix);
            const swiftMult = elite && resolvedAffix === '迅捷' ? (em.swiftSpeedMult || 1.4) : 1;
            const maxHp = Math.round(def.hp * sc.hp * (em.hpMult || 1));
            const e = {
                type: type, name: def.name, x: pos.x, y: pos.y,
                radius: def.radius * (em.radiusMult || 1),
                hp: maxHp, maxHp: maxHp,
                speed: def.speed * sc.speed * swiftMult,
                damage: def.damage * sc.damage * (em.damageMult || 1),
                xp: Math.round(def.xp * (em.xpMult || 1)),
                color: def.color, isElite: elite, affix: resolvedAffix,
                attackTimer: this.rng.range(0.4, def.attackInterval || 1.2),
                telegraphTimer: 0, chargeTimer: 0, chargeVx: 0, chargeVy: 0,
                shield: elite && eIsHardShell(resolvedAffix) ? Math.round(maxHp * 0.35) : 0,
                status: this.makeStatus(), facing: 0, hitFlash: 0, moving: false,
            };
            e.facing = Math.atan2(this.player.y - e.y, this.player.x - e.x);
            this.enemies.push(e);
            return e;
        }

        spawnElite() {
            const e = this.spawnEnemyFromEdge(this.pickEnemyType(), true);
            if (e) this.addFloat(e.x, e.y - 26, '精英 · ' + e.affix, '#ffd54f');
        }

        updateSpawner(dt) {
            if (this.phase !== 'playing') return;
            if (this.surge) {
                this.surge.left -= dt;
                if (this.surge.left <= 0) this.surge = null;
            } else {
                this.surgeCooldown -= dt;
                if (this.surgeCooldown <= 0) {
                    this.surgeCooldown = this.rng.range(C.spawn.surgeMinInterval, C.spawn.surgeMaxInterval);
                    this.surge = { left: this.rng.range(C.spawn.surgeMinDuration, C.spawn.surgeMaxDuration) };
                    this.setBanner('怪潮来袭！', 1.4);
                }
            }
            this.spawnAccumulator += this.spawnRate() * dt * (this.roomType === 'quest' ? 0.8 : 1);
            while (this.spawnAccumulator >= 1) {
                this.spawnAccumulator -= 1;
                if (this.enemies.length >= C.spawn.maxOnScreen) break;
                const elite = this.rng.chance(0.03 + this.endlessCycle * C.endless.eliteRatioPerCycle);
                this.spawnEnemyFromEdge(this.pickEnemyType(), elite);
            }
        }

        /* ---------- 玩家移动与自动攻击 ---------- */

        weaponForMode() {
            if (this.attackForm) return this.attackForm;
            if (this.attackMode === this.character.attackType) return this.character.weaponId;
            return this.attackMode === 'melee' ? 'iron_slash' : 'arcane_bolt';
        }

        /* 按 F 在角色的「远程 → 近战 → 法术范围」三形态间循环 */
        setAttackForm(mode) {
            if (C.attackFormOrder.indexOf(mode) < 0) return false;
            const kit = C.characterKits[this.character.id] || {};
            this.attackMode = mode;
            this.attackForm = kit[mode] || null;
            this.attackTimer = Math.min(this.attackTimer, 0.15);
            const form = C.attackForms[mode];
            const w = C.weapons[this.weaponForMode()];
            this.setBanner('切换' + form.name + '：' + w.name, 1.4);
            SR.SFX && SR.SFX.card && SR.SFX.card();
            this.emit();
            return true;
        }

        cycleAttackMode() {
            const order = C.attackFormOrder;
            const idx = order.indexOf(this.attackMode);
            return this.setAttackForm(order[(idx + 1) % order.length]);
        }

        /* 兼容旧版远程 / 近战二态切换接口（工具与既有测试仍可调用） */
        toggleAttackMode() {
            this.attackForm = null;
            this.attackMode = this.attackMode === 'ranged' ? 'melee' : 'ranged';
            this.attackTimer = Math.min(this.attackTimer, 0.15);
            const w = C.weapons[this.weaponForMode()];
            this.setBanner('切换' + (this.attackMode === 'melee' ? '近战武器：' : '远程法术：') + w.name, 1.4);
            this.emit();
        }

        toggleAutoAim() {
            // 自动攻击为默认行为：此按钮保留用于切换“自动索敌范围提示”
            this.showRange = !this.showRange;
            this.emit();
        }

        attackInterval() {
            const scroll = this.scrolls.find(function (s) { return s.def.cooldownMult; });
            const scrollFactor = scroll ? scroll.def.cooldownMult : 1;
            const contractFactor = this.contract ? C.contract.cooldownMult : 1;
            const furyFactor = this.relicFlags.low_hp_fury && this.player.hp < this.player.maxHp * 0.35
                ? 1 / 1.35 : 1;
            const ground = this.terrainAt(this.player.x, this.player.y);
            const gdef = ground ? C.terrain.types[ground.type] : null;
            const terrainFactor = gdef && gdef.attackIntervalMult ? gdef.attackIntervalMult : 1;
            return C.player.attackInterval * this.stats.attackIntervalMult * scrollFactor *
                contractFactor * furyFactor * terrainFactor;
        }

        elementForHit() {
            if (!this.elements.length) return null;
            if (this.elements.length === 1) return this.elements[0];
            return this.elements[Math.floor(this.attackTimer * 1000 + this.swingCount) % this.elements.length];
        }

        computeHitDamage(isSignature, target) {
            let dmg = SR.normalDamageOf(this.stats);
            const forcedCrit = this.forcedCritCharges > 0;
            const crit = forcedCrit || this.rng.next() < this.stats.critRate;
            if (forcedCrit) this.forcedCritCharges--;
            if (crit) dmg *= this.stats.critDamage;
            dmg *= 1 + (this.character.sunDamage || 0) + (this.character.moonDamage || 0);
            if (isSignature && this.contract) dmg *= C.contract.damageMult;
            const scroll = this.scrolls.find(function (s) { return s.def.damageMult; });
            if (scroll) dmg *= scroll.def.damageMult;
            if (target && target.status.vulnerable > 0) dmg *= 1.2;
            for (const fid of this.fusions) {
                const f = SR.fusionFor(fid);
                if (f && target && f.pair.indexOf(target.status.lastElement) >= 0) dmg *= 1.2;
            }
            return { value: dmg, crit: crit };
        }

        nearestEnemy(from, maxRange, exclude) {
            let best = null;
            let bestD = maxRange || Infinity;
            for (const e of this.enemies) {
                if (e.hp <= 0 || (exclude && exclude.indexOf(e) >= 0)) continue;
                const d = dist(from || this.player, e);
                if (d < bestD) { bestD = d; best = e; }
            }
            if (this.boss && this.boss.hp > 0) {
                const d = dist(from || this.player, this.boss);
                if (d < bestD) { bestD = d; best = this.boss; }
            }
            return best;
        }

        /* 遍历敌人 + 存活 Boss，不分配临时 concat 数组；回调返回 false 可提前停止 */
        forEachTarget(fn) {
            for (let i = 0; i < this.enemies.length; ++i) {
                const e = this.enemies[i];
                if (e.hp > 0 && fn(e) === false) return;
            }
            if (this.boss && this.boss.hp > 0) fn(this.boss);
        }

        updatePlayer(dt) {
            const p = this.player;
            const inp = this.input;
            p.invuln = Math.max(0, p.invuln - dt);
            p.hitFlash = Math.max(0, p.hitFlash - dt);
            p.recoil = Math.max(0, p.recoil - dt * 4);
            p.dashCd = Math.max(0, p.dashCd - dt);

            let dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0) + (inp.stickX || 0);
            let dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0) + (inp.stickY || 0);
            if (dx === 0 && dy === 0 && inp.pointerDown && inp.aim && !this.manualMeleeMode()) {
                const adx = inp.aim.x - p.x;
                const ady = inp.aim.y - p.y;
                const len = Math.hypot(adx, ady);
                if (len > 12) { dx = adx / len; dy = ady / len; }
            }
            const len = Math.hypot(dx, dy);
            if (len > 0) { dx /= len; dy /= len; }

            if (inp.dash && p.dashCd <= 0) {
                inp.dash = false;
                p.dashCd = this.dashCooldownTotal();
                p.dashTimer = C.player.dashDuration;
                const dlen = len || 1;
                p.dashVx = (len ? dx : Math.cos(p.aimAngle)) * C.stats.moveSpeed * C.player.dashSpeedMult;
                p.dashVy = (len ? dy : Math.sin(p.aimAngle)) * C.stats.moveSpeed * C.player.dashSpeedMult;
                if (this.relicFlags.dash_echo) {
                    const vlen = Math.hypot(p.dashVx, p.dashVy) || 1;
                    for (let i = 1; i <= 3; ++i) {
                        this.pendingBlasts.push({
                            x: p.x + p.dashVx / vlen * i * 28,
                            y: p.y + p.dashVy / vlen * i * 28,
                            r: 52, damage: SR.normalDamageOf(this.stats) * 0.65,
                            element: null, crit: false, source: '闪避残影',
                            color: '#b57cff', timeLeft: 0.4,
                        });
                    }
                }
                SR.SFX && SR.SFX.dash && SR.SFX.dash();
            }
            const scrollSpeed = this.scrolls.find(function (s) { return s.def.speedMult; });
            const pg = this.terrainAt(p.x, p.y);
            const pgDef = pg ? C.terrain.types[pg.type] : null;
            const speed = this.stats.moveSpeed * (scrollSpeed ? scrollSpeed.def.speedMult : 1) *
                (pgDef ? (pgDef.speedMult || 1) : 1);
            if (p.dashTimer > 0) {
                p.dashTimer -= dt;
                p.x += p.dashVx * dt;
                p.y += p.dashVy * dt;
                this.slideVx = 0;
                this.slideVy = 0;
            } else if (len > 0) {
                p.x += dx * speed * dt;
                p.y += dy * speed * dt;
                if (pgDef && pgDef.slide) {
                    this.slideVx = dx * speed;
                    this.slideVy = dy * speed;
                } else {
                    this.slideVx = 0;
                    this.slideVy = 0;
                }
            } else if (pgDef && pgDef.slide && (this.slideVx || this.slideVy)) {
                // 冰面惯性：松开方向键后仍滑行并逐渐衰减
                p.x += this.slideVx * dt;
                p.y += this.slideVy * dt;
                const decay = Math.exp(-C.terrain.mechanics.iceSlideDecay * dt);
                this.slideVx *= decay;
                this.slideVy *= decay;
                if (Math.hypot(this.slideVx, this.slideVy) < 8) { this.slideVx = 0; this.slideVy = 0; }
            }
            // 河道 / 风道水流推力：顺流加速、逆流阻滞
            if (p.dashTimer <= 0 && pg && pg.flowX) {
                p.x += pg.flowX * dt;
                p.y += pg.flowY * dt;
            }
            p.moving = len > 0 || p.dashTimer > 0;
            if (p.moving) p.walkTime += dt * 9;
            this.collideObstacles(p, p.radius);
            this.clampToRoom(p, p.radius);

            // 回血属性：持续回复至 75% 最大生命上限
            if (this.stats.regen > 0) {
                const cap = p.maxHp * C.stats.regenCapRatio;
                if (p.hp < cap) p.hp = Math.min(cap, p.hp + p.maxHp * this.stats.regen * dt);
            }

            const manualMelee = this.manualMeleeMode();
            if (manualMelee && this.input.aim) {
                p.aimAngle = Math.atan2(this.input.aim.y - p.y, this.input.aim.x - p.x);
            } else {
                const target = this.nearestEnemy(p, this.stats.attackRange * 1.6);
                if (target) p.aimAngle = Math.atan2(target.y - p.y, target.x - p.x);
                else if (len > 0) p.aimAngle = Math.atan2(dy, dx);
            }
        }

        manualMeleeMode() {
            return this.attackMode === 'melee' && !this.autoAttack;
        }

        toggleAutoAttack() {
            this.autoAttack = !this.autoAttack;
            this.setBanner(this.autoAttack ? '近战自动攻击：开' :
                '近战手动模式：按住左键朝鼠标方向攻击', 1.8);
            this.emit();
        }

        manualAttack() {
            if (this.phase !== 'playing' || !this.manualMeleeMode() || this.attackTimer > 0) return false;
            const p = this.player;
            let angle = p.aimAngle;
            if (this.input.aim) angle = Math.atan2(this.input.aim.y - p.y, this.input.aim.x - p.x);
            p.aimAngle = angle;
            this.attackTimer = this.attackInterval();
            p.recoil = 1;
            this.fireWeapon(this.weaponForMode(),
                { x: p.x + Math.cos(angle) * 120, y: p.y + Math.sin(angle) * 120 }, true);
            return true;
        }

        weaponRadius(weaponId) {
            const lv = this.spellLevel;
            if (weaponId === 'arcane_greatsword') {
                return this.stats.attackRange * (0.62 + Math.min(0.18, lv * 0.007));
            }
            if (weaponId === 'sun_pulse') {
                return this.stats.attackRange * (0.56 + Math.min(0.16, lv * 0.006));
            }
            const def = C.weapons[weaponId];
            if (def && def.category === 'melee' && def.radiusFactor) {
                return this.stats.attackRange * (def.radiusFactor + Math.min(0.14, lv * 0.006));
            }
            if (def && def.category === 'spell' && def.spellRadius) {
                return def.spellRadius * (1 + Math.min(0.30, lv * 0.02));
            }
            return this.stats.attackRange;
        }

        updateAutoAttack(dt) {
            this.attackTimer -= dt;
            if (this.manualMeleeMode()) {
                if (this.input.pointerDown && this.attackTimer <= 0) this.manualAttack();
                return;
            }
            if (this.attackTimer > 0) return;
            const weaponId = this.weaponForMode();
            const def = C.weapons[weaponId];
            if (def && def.category === 'spell') {
                // 法术范围形态：在索敌范围内的目标处展开法阵，避免空放
                const range = Math.max(this.stats.attackRange * 1.3, this.weaponRadius(weaponId) * 0.85);
                const spellTarget = this.nearestEnemy(this.player, range);
                if (!spellTarget) { this.attackTimer = 0.08; return; }
                this.attackTimer = this.attackInterval();
                this.player.recoil = 1;
                this.fireWeapon(weaponId, spellTarget);
                return;
            }
            // 自动索敌范围必须与近战挥砍 / 太阳脉冲实际命中半径一致（+最小怪半径 9px），否则会空挥
            const range = def && (def.category === 'melee' || weaponId === 'sun_pulse')
                ? this.weaponRadius(weaponId) + 9 : this.stats.attackRange;
            const target = this.nearestEnemy(this.player, range);
            if (!target) { this.attackTimer = 0.08; return; }
            this.attackTimer = this.attackInterval();
            this.player.recoil = 1;
            this.fireWeapon(weaponId, target);
        }

        fireWeapon(weaponId, target, directed) {
            const angle = Math.atan2(target.y - this.player.y, target.x - this.player.x);
            const p = this.player;
            const isSignature = weaponId === this.character.weaponId;
            const lv = this.spellLevel;
            const element = this.elementForHit();

            if (weaponId === 'astral_orb') {
                // 星体法师：不再发射弹幕，改为从敌人头顶召唤星体砸向敌人
                const count = 1 + (lv >= 5 ? 1 : 0) + (lv >= 10 ? 1 : 0) + (lv >= 15 ? 1 : 0) +
                    (this.signatureChoice === 'astral_count' ? C.progression.astralCountBonus : 0);
                const targets = [];
                const exclude = [];
                for (let i = 0; i < count; ++i) {
                    let t = i === 0 ? target : this.nearestEnemy(target, 360, exclude);
                    if (!t) t = target;
                    if (!t) break;
                    targets.push(t);
                    if (exclude.indexOf(t) < 0) exclude.push(t);
                }
                for (const t of targets) this.spawnMeteor(t, element, isSignature);
            } else if (weaponId === 'arcane_greatsword') {
                const extraSwings = this.signatureChoice === 'greatsword_count'
                    ? C.progression.greatswordExtraSwings : 0;
                this.swingCount++;
                const surge = this.swingCount % 3 === 0 ? 1.6 : 1;
                const radius = this.weaponRadius(weaponId);
                for (let s = 0; s <= extraSwings; ++s) {
                    const a = angle + s * 0.18;
                    this.addFx({ type: 'arc', x: p.x, y: p.y, r: radius + s * 8, angle: a,
                        color: '#b8dcff', life: 0.28 + s * 0.06, maxLife: 0.28 + s * 0.06 });
                }
                let hits = 0;
                this.forEachTarget((e) => {
                    let inCone = true;
                    if (directed) {
                        const ea = Math.atan2(e.y - p.y, e.x - p.x);
                        inCone = Math.abs(Math.atan2(Math.sin(ea - angle), Math.cos(ea - angle))) <= 1.05;
                    }
                    if (inCone && dist(p, e) <= radius + e.radius) {
                        const hit = this.computeHitDamage(isSignature, e);
                        let total = surge;
                        if (extraSwings) total += extraSwings * C.progression.greatswordExtraDamageMult;
                        this.damageEnemy(e, hit.value * total, '奥术阔剑', element, hit.crit);
                        hits++;
                        if (hits >= 3 + Math.floor(lv / 6)) return false;
                    }
                });
                if (this.signatureChoice === 'greatsword_shock' && surge > 1) {
                    this.hazards.push({ type: 'shockwave', x: p.x, y: p.y, r: 20,
                        maxR: radius * 1.5, speed: 420, hit: false, friendly: true,
                        damage: Math.round(SR.normalDamageOf(this.stats) * 0.9),
                        source: '震地重斩', color: '#b8dcff' });
                    this.addFloat(p.x, p.y - 34, '震地重斩！', '#b8dcff');
                }
            } else if (weaponId === 'sun_pulse') {
                const radius = this.weaponRadius(weaponId);
                const elementHit = this.computeHitDamage(isSignature, null);
                this.addFx({ type: 'ring', x: p.x, y: p.y, r: radius, color: '#ffbe4f',
                    life: 0.35, maxLife: 0.35 });
                this.forEachTarget((e) => {
                    if (dist(p, e) <= radius + e.radius) {
                        const hit = this.computeHitDamage(isSignature, e);
                        this.damageEnemy(e, hit.value * 1.35, '太阳脉冲', element, hit.crit);
                    }
                });
                if (this.signatureChoice === 'sun_field') {
                    this.hazards.push({ type: 'sun_field', x: p.x, y: p.y, r: radius,
                        timeLeft: 4, tick: 0, element: element, damageMult: 0.45 });
                }
                if (this.signatureChoice === 'sun_chain') {
                    this.pendingBlasts.push({ x: p.x, y: p.y,
                        r: radius * C.progression.sunChainRadiusMult,
                        damage: elementHit.value * C.progression.sunChainDamageMult,
                        element: element, crit: elementHit.crit,
                        source: '耀斑连爆', color: '#ff7a59',
                        timeLeft: C.progression.sunChainDelay });
                }
            } else if (weaponId === 'crescent_boomerang') {
                const extra = this.signatureChoice === 'moon_count' ? 1 : 0;
                const frost = this.signatureChoice === 'moon_frost';
                const count = (lv >= 8 ? 2 : 1) + extra;
                const pierce = 4 + Math.floor(lv / 5) + extra +
                    (frost ? C.progression.moonFrostPierceBonus : 0);
                for (let i = 0; i < count; ++i) {
                    const a = angle + (i - (count - 1) / 2) * 0.3;
                    this.spawnPlayerProjectile(p.x, p.y, a, 330, 1, element,
                        pierce, '新月回旋镖', 10,
                        { boomerang: true, signature: isSignature, hitSet: [], moonFrost: frost });
                }
            } else if (weaponId === 'arcane_bolt') {
                this.spawnPlayerProjectile(p.x, p.y, angle, 420, 1, element, 0,
                    '基础魔弹', 7, { homing: false, signature: false });
            } else if (weaponId === 'star_blade' || weaponId === 'solar_saber' || weaponId === 'moon_sickle') {
                const def = C.weapons[weaponId];
                const radius = this.weaponRadius(weaponId);
                const hitEl = element || def.bonusElement || null;
                this.addFx({ type: 'arc', x: p.x, y: p.y, r: radius, angle: angle,
                    color: def.color, life: 0.26, maxLife: 0.26 });
                this.forEachTarget((e) => {
                    const ea = Math.atan2(e.y - p.y, e.x - p.x);
                    const diff = directed
                        ? Math.abs(Math.atan2(Math.sin(ea - angle), Math.cos(ea - angle))) : 0;
                    if (diff <= 1.15 && dist(p, e) <= radius + e.radius) {
                        const hit = this.computeHitDamage(false, e);
                        this.damageEnemy(e, hit.value * (def.damageMult || 1), def.name, hitEl, hit.crit);
                    }
                });
            } else if (weaponId === 'sword_wave') {
                const def = C.weapons[weaponId];
                this.spawnPlayerProjectile(p.x, p.y, angle, def.projectileSpeed,
                    def.damageMult || 1, element, def.pierce || 4, def.name, 11,
                    { homing: false, signature: false, wave: true });
            } else if (weaponId === 'star_nova' || weaponId === 'earth_shock' ||
                weaponId === 'sun_flare' || weaponId === 'lunar_tide') {
                const def = C.weapons[weaponId];
                const radius = this.weaponRadius(weaponId);
                const cx = target ? target.x : p.x;
                const cy = target ? target.y : p.y;
                const hit = this.computeHitDamage(false, target);
                this.addFx({ type: 'ring', x: cx, y: cy, r: radius, color: def.color,
                    life: 0.38, maxLife: 0.38 });
                this.forEachTarget((e) => {
                    if (Math.hypot(cx - e.x, cy - e.y) <= radius + e.radius) {
                        this.damageEnemy(e, hit.value * (def.damageMult || 1),
                            def.name, element, hit.crit);
                        if (def.slowArea) e.status.ice = Math.max(e.status.ice, C.elements.duration);
                    }
                });
                if (def.doubleBlast) {
                    this.pendingBlasts.push({
                        x: cx, y: cy, r: radius * 0.82,
                        damage: hit.value * 0.65, element: element, crit: hit.crit,
                        source: def.name + '·二段', color: def.color,
                        timeLeft: C.progression.sunChainDelay,
                    });
                }
                if (def.shockwave) {
                    this.hazards.push({ type: 'shockwave', x: cx, y: cy, r: 20,
                        maxR: radius * 1.5, speed: 420, hit: false, friendly: true,
                        damage: Math.round(SR.normalDamageOf(this.stats) * 0.8),
                        source: def.name, color: def.color });
                }
            } else {
                const radius = this.stats.attackRange * 0.62;
                this.addFx({ type: 'arc', x: p.x, y: p.y, r: radius, angle: angle,
                    color: '#e6ecf8', life: 0.22, maxLife: 0.22 });
                this.forEachTarget((e) => {
                    const ea = Math.atan2(e.y - p.y, e.x - p.x);
                    let diff = Math.abs(Math.atan2(Math.sin(ea - angle), Math.cos(ea - angle)));
                    if (diff <= 1.05 && dist(p, e) <= radius + e.radius) {
                        const hit = this.computeHitDamage(false, e);
                        this.damageEnemy(e, hit.value, '铁制长剑', element, hit.crit);
                    }
                });
            }
            SR.SFX && SR.SFX.hit && SR.SFX.hit();
        }

        /* 星体法师：在敌人头顶生成下坠星体，落点爆炸 */
        spawnMeteor(target, element, isSignature) {
            const hit = this.computeHitDamage(isSignature, target);
            const blast = this.signatureChoice === 'astral_blast';
            this.meteors.push({
                x: target.x, y: target.y - 340, tx: target.x, ty: target.y,
                speed: 620, radius: 14,
                blastRadius: 56 * (blast ? C.progression.astralBlastMult : 1),
                damage: hit.value * (blast ? C.progression.astralBlastDamageMult : 1),
                crit: hit.crit, element: element, color: '#b57cff',
            });
        }

        updateMeteors(dt) {
            for (const m of this.meteors) {
                m.y += m.speed * dt;
                if (m.y >= m.ty) {
                    m.y = m.ty;
                    m.done = true;
                    SR.SFX && SR.SFX.meteor && SR.SFX.meteor();
                    this.blastArea(m.tx, m.ty, m.blastRadius, m.damage, m.element, m.crit,
                        '星体砸落', m.color);
                }
            }
            this.meteors = this.meteors.filter(function (m) { return !m.done; });
        }

        blastArea(x, y, radius, damage, element, crit, source, color) {
            this.addFx({ type: 'ring', x: x, y: y, r: radius, color: color || '#b57cff',
                life: 0.34, maxLife: 0.34 });
            this.forEachTarget((e) => {
                if (Math.hypot(e.x - x, e.y - y) <= radius + e.radius) {
                    this.damageEnemy(e, damage, source, element, crit);
                }
            });
        }

        updatePendingBlasts(dt) {
            for (const b of this.pendingBlasts) {
                b.timeLeft -= dt;
                if (b.timeLeft <= 0) {
                    b.done = true;
                    this.blastArea(b.x, b.y, b.r, b.damage, b.element, b.crit, b.source, b.color);
                }
            }
            this.pendingBlasts = this.pendingBlasts.filter(function (b) { return !b.done; });
        }

        spawnPlayerProjectile(x, y, angle, speed, damageMult, element, pierce, source, radius, opts) {
            opts = opts || {};
            const hit = this.computeHitDamage(!!opts.signature, null);
            this.projectiles.push({
                friendly: true, x: x, y: y,
                vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
                speed: speed, damage: hit.value * damageMult, crit: hit.crit,
                element: element, pierce: pierce || 0, source: source,
                radius: radius || 6, color: C.weapons[
                    opts.signature ? this.character.weaponId : (this.attackMode === 'melee' ? 'iron_slash' : 'arcane_bolt')
                ].color,
                life: opts.boomerang ? 1.1 : 1.5, maxLife: opts.boomerang ? 1.1 : 1.5,
                homing: !!opts.homing, boomerang: !!opts.boomerang,
                signature: !!opts.signature, moonFrost: !!opts.moonFrost,
                prismBounced: !!opts.prismBounced,
                hitSet: opts.hitSet || [], returned: false,
                originX: x, originY: y,
            });
        }

        spawnEnemyProjectile(x, y, tx, ty, speed, damage, color, homing) {
            if (this.mutation === 'bullet_hell') speed *= 1.25;
            const a = Math.atan2(ty - y, tx - x);
            this.projectiles.push({
                friendly: false, x: x, y: y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
                speed: speed, damage: damage, radius: 6, color: color || '#ff8a65',
                life: 4, homing: !!homing,
            });
        }

        /* ---------- 敌人与碰撞 ---------- */

        collideObstacles(entity, radius) {
            const t = C.canvas.wallThickness;
            for (const o of this.obstacles) {
                const cx = clamp(entity.x, o.x, o.x + o.w);
                const cy = clamp(entity.y, o.y, o.y + o.h);
                const dx = entity.x - cx;
                const dy = entity.y - cy;
                const d2 = dx * dx + dy * dy;
                if (d2 >= radius * radius) continue;
                const d = Math.sqrt(d2);
                if (d > 0.001) {
                    entity.x += (dx / d) * (radius - d);
                    entity.y += (dy / d) * (radius - d);
                } else {
                    const left = Math.abs(entity.x - o.x);
                    const right = Math.abs(o.x + o.w - entity.x);
                    const top = Math.abs(entity.y - o.y);
                    const bottom = Math.abs(o.y + o.h - entity.y);
                    const m = Math.min(left, right, top, bottom);
                    if (m === left) entity.x = o.x - radius;
                    else if (m === right) entity.x = o.x + o.w + radius;
                    else if (m === top) entity.y = o.y - radius;
                    else entity.y = o.y + o.h + radius;
                }
            }
            this.clampToRoom(entity, radius, t);
        }

        clampToRoom(entity, radius, thickness) {
            const t = thickness === undefined ? C.canvas.wallThickness : thickness;
            entity.x = clamp(entity.x, t + radius, C.canvas.roomWidth - t - radius);
            entity.y = clamp(entity.y, t + radius, C.canvas.roomHeight - t - radius);
        }

        insideObstacle(x, y, radius) {
            for (const o of this.obstacles) {
                const cx = clamp(x, o.x, o.x + o.w);
                const cy = clamp(y, o.y, o.y + o.h);
                if (Math.hypot(x - cx, y - cy) < radius) return true;
            }
            return false;
        }

        segmentClearOfObstacles(x1, y1, x2, y2, radius) {
            const steps = 12;
            for (let i = 0; i <= steps; ++i) {
                const t = i / steps;
                if (this.insideObstacle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, radius)) return false;
            }
            return true;
        }

        updateEnemies(dt) {
            const p = this.player;
            const phasing = p.invuln > 0 || p.dashTimer > 0; // 无敌帧 / 闪避期可穿怪不穿墙
            const em = C.enemies.elite;
            const auraElites = this.enemies.filter(function (e) {
                return e.hp > 0 && e.isElite && e.affix === '光环';
            });
            // 80px 空间哈希：同类分离只检查自身及周围 3×3 格，避免 O(n²)
            const grid = new Map();
            for (const e of this.enemies) {
                if (e.hp <= 0) continue;
                const key = Math.floor(e.x / SEPARATION_CELL) * 4096 + Math.floor(e.y / SEPARATION_CELL);
                let bucket = grid.get(key);
                if (!bucket) { bucket = []; grid.set(key, bucket); }
                bucket.push(e);
            }
            for (const e of this.enemies) {
                if (e.hp <= 0) continue;
                e.hitFlash = Math.max(0, e.hitFlash - dt);
                const def = C.enemies[e.type];
                const angleToPlayer = Math.atan2(p.y - e.y, p.x - e.x);
                const d = dist(e, p);
                const keep = e.type === 'archer' ? (def.keepDistance || 145) : 0;
                e.moving = d > keep + e.radius + p.radius;

                // 光环精英：180px 内其他怪物移速 +20%（单个光环生效，不叠加）
                let auraMult = 1;
                if (!(e.isElite && e.affix === '光环')) {
                    for (const a of auraElites) {
                        if (a !== e && Math.hypot(e.x - a.x, e.y - a.y) <= (em.auraRadius || 180)) {
                            auraMult = em.auraSpeedMult || 1.2;
                            break;
                        }
                    }
                }

                let vx = 0;
                let vy = 0;
                if (e.chargeTimer > 0) {
                    e.chargeTimer -= dt;
                    vx = e.chargeVx;
                    vy = e.chargeVy;
                } else if (e.telegraphTimer > 0) {
                    e.telegraphTimer -= dt;
                    if (e.telegraphTimer <= 0) {
                        e.chargeTimer = 0.42;
                        e.chargeVx = Math.cos(angleToPlayer) * def.chargeSpeed;
                        e.chargeVy = Math.sin(angleToPlayer) * def.chargeSpeed;
                    }
                } else if (e.moving) {
                    vx = Math.cos(angleToPlayer) * e.speed * auraMult;
                    vy = Math.sin(angleToPlayer) * e.speed * auraMult;
                    if (e.type === 'charger') {
                        e.attackTimer -= dt;
                        if (e.attackTimer <= 0 && d < 320) {
                            e.telegraphTimer = def.telegraph;
                            e.attackTimer = def.cooldown;
                        }
                    }
                }
                // 同类轻微分离，仅遍历 3×3 相邻格（格宽 80px > 最大 minD）
                const gx = Math.floor(e.x / SEPARATION_CELL);
                const gy = Math.floor(e.y / SEPARATION_CELL);
                for (let ox = gx - 1; ox <= gx + 1; ++ox) {
                    for (let oy = gy - 1; oy <= gy + 1; ++oy) {
                        const bucket = grid.get(ox * 4096 + oy);
                        if (!bucket) continue;
                        for (const o of bucket) {
                            if (o === e || o.hp <= 0) continue;
                            const dx = e.x - o.x;
                            const dy = e.y - o.y;
                            const dd = Math.hypot(dx, dy);
                            const minD = (e.radius + o.radius) * 0.75;
                            if (dd > 0.001 && dd < minD) {
                                vx += (dx / dd) * 45;
                                vy += (dy / dd) * 45;
                            }
                        }
                    }
                }
                const eg = this.terrainAt(e.x, e.y);
                const egDef = eg ? C.terrain.types[eg.type] : null;
                const gMult = egDef ? (egDef.speedMult || 1) : 1;
                e.x += vx * gMult * dt + (eg ? (eg.flowX || 0) * dt : 0);
                e.y += vy * gMult * dt + (eg ? (eg.flowY || 0) * dt : 0);
                this.collideObstacles(e, e.radius);
                e.facing = Math.atan2(this.player.y - e.y, this.player.x - e.x); // 始终正对玩家

                // 非无敌期存在轻微接触推挤与接触伤害；闪避 / 无敌帧跳过两者，可穿透怪群
                const ep = dist(e, p);
                if (!phasing && ep < e.radius + p.radius) {
                    const push = e.radius + p.radius - ep;
                    const pa = Math.atan2(p.y - e.y, p.x - e.x);
                    p.x += Math.cos(pa) * push;
                    p.y += Math.sin(pa) * push;
                    this.collideObstacles(p, p.radius);
                }
                if (!phasing && ep <= e.radius + p.radius + 2) {
                    this.applyDamageToPlayer(Math.max(1, Math.round(e.damage * C.player.contactDamageMult)), def.name);
                }
                // 远程怪射击（比例已大幅降低）
                if (e.type === 'archer') {
                    e.attackTimer -= dt;
                    if (e.attackTimer <= 0 && d < 420) {
                        e.attackTimer = def.attackInterval;
                        this.spawnEnemyProjectile(e.x, e.y, p.x, p.y, def.projectileSpeed,
                            e.damage, '#a2e07a', false);
                    }
                }
                // 状态持续
                if (e.status.fire > 0) {
                    e.status.fire -= dt;
                    this.damageEnemy(e, C.elements.burnDps * dt, '灼烧', null, false, true);
                }
                if (e.status.ice > 0) e.status.ice -= dt;
                if (e.status.vulnerable > 0) e.status.vulnerable -= dt;
            }
            this.enemies = this.enemies.filter(function (e) { return e.hp > 0; });
        }

        updateProjectiles(dt) {
            const p = this.player;
            for (const b of this.projectiles) {
                if (b.life <= 0) continue;
                b.life -= dt;
                if (b.boomerang && !b.returned && b.life <= 0) {
                    b.returned = true;
                    b.hitSet = [];
                    b.life = 0.9;
                }
                if (b.boomerang && b.returned) {
                    const a = Math.atan2(p.y - b.y, p.x - b.x);
                    b.vx = Math.cos(a) * b.speed;
                    b.vy = Math.sin(a) * b.speed;
                    if (Math.hypot(p.x - b.x, p.y - b.y) < 24) b.life = 0;
                }
                if (b.friendly && b.homing) {
                    const target = this.nearestEnemy(b, 210);
                    if (target) {
                        const a = Math.atan2(target.y - b.y, target.x - b.x);
                        b.vx += (Math.cos(a) * b.speed - b.vx) * Math.min(1, dt * 6);
                        b.vy += (Math.sin(a) * b.speed - b.vy) * Math.min(1, dt * 6);
                    }
                }
                if (!b.friendly && b.homing) {
                    const a = Math.atan2(p.y - b.y, p.x - b.x);
                    b.vx += (Math.cos(a) * b.speed - b.vx) * Math.min(1, dt * 2.5);
                    b.vy += (Math.sin(a) * b.speed - b.vy) * Math.min(1, dt * 2.5);
                }
                b.x += b.vx * dt;
                b.y += b.vy * dt;
                // 弹幕出界即失效，不再参与后续碰撞循环（回旋镖需返回玩家，例外）
                if (!b.boomerang && (b.x < 0 || b.x > C.canvas.roomWidth ||
                    b.y < 0 || b.y > C.canvas.roomHeight)) {
                    b.life = 0;
                    continue;
                }

                if (b.friendly) {
                    this.forEachTarget((e) => {
                        if (b.hitSet.indexOf(e) >= 0) return;
                        if (Math.hypot(b.x - e.x, b.y - e.y) <= b.radius + e.radius) {
                            b.hitSet.push(e);
                            this.damageEnemy(e, b.damage, b.source, b.element, b.crit);
                            if (b.moonFrost) {
                                e.status.ice = C.elements.duration;
                                e.status.acidStacks = Math.min(C.elements.acidMaxStacks,
                                    e.status.acidStacks + 1);
                            }
                            if (this.relicFlags.prism_lens && !b.prismBounced) {
                                const next = this.nearestEnemy(e, 120, b.hitSet.concat([e]));
                                if (next) {
                                    b.prismBounced = true;
                                    const na = Math.atan2(next.y - e.y, next.x - e.x);
                                    const off = (e.radius || 12) + 8;
                                    this.spawnPlayerProjectile(
                                        e.x + Math.cos(na) * off, e.y + Math.sin(na) * off,
                                        na, b.speed * 0.9, 0.6, b.element, 0, '弹射棱镜', 5,
                                        { prismBounced: true, hitSet: b.hitSet.concat([e]) });
                                }
                            }
                            if (b.pierce > 0) { b.pierce--; }
                            else if (!b.boomerang) { b.life = 0; return false; }
                        }
                    });
                    if (b.life <= 0) continue;
                } else if (Math.hypot(b.x - p.x, b.y - p.y) <= b.radius + p.radius) {
                    this.applyDamageToPlayer(b.damage, '敌方弹幕');
                    b.life = 0;
                }
                if (this.insideObstacle(b.x, b.y, b.radius)) {
                    if (b.boomerang && !b.returned) { b.returned = true; b.hitSet = []; b.life = 0.9; }
                    else b.life = 0;
                }
            }
            this.projectiles = this.projectiles.filter(function (b) { return b.life > 0; });
        }

        /* ---------- 伤害、元素与反应 ---------- */

        applyElement(enemy, element, silent) {
            if (!element || !enemy || !enemy.status) return;
            enemy.status.lastElement = element;
            const other = ['fire', 'ice', 'lightning'].find(function (k) {
                return k !== element && enemy.status[k] > 0;
            }) || (enemy.status.acidStacks > 0 && element !== 'acid' ? 'acid' : null);
            if (element === 'acid') {
                enemy.status.acidStacks = Math.min(C.elements.acidMaxStacks, enemy.status.acidStacks + 1);
            } else {
                enemy.status[element] = C.elements.duration;
            }
            if (other && !silent) this.triggerReaction(other, element, enemy);
        }

        triggerReaction(a, b, enemy) {
            const key = SR.resolveReaction(a, b);
            if (!key) return;
            const cd = enemy.status.reactionCD || 0;
            if (cd > this.runTime) return;
            enemy.status.reactionCD = this.runTime + C.elements.reactionCD;
            this.statsRuntime.reactions[key] = (this.statsRuntime.reactions[key] || 0) + 1;
            if (key === 'conflict') {
                this.statsRuntime.conflicts++;
                metaStat('conflicts', 1);
                enemy.status.fire = 0;
                enemy.status.ice = 0;
                return; // 冲突不计入连击
            }
            metaStat('reactions', 1);
            // 群体 AOE 同帧连锁时按全局冷却计一次连击，防止瞬间灌水 ×20
            if (!this.reactionComboCd || this.reactionComboCd <= 0) {
                this.reactionCombo++;
                this.reactionComboCd = REACTION_COMBO_CD;
                this.reactionComboTimer = this.comboWindow();
                this.reactionFlash = C.elements.comboFlash;
                this.statsRuntime.maxReactionCombo = Math.max(
                    this.statsRuntime.maxReactionCombo || 0, this.reactionCombo);
                if (this.reactionCombo >= 10) this.unlockMetaAchievement('combo_10');
            }
            this.addFloat(enemy.x, enemy.y - enemy.radius - 26,
                '反应 ×' + this.reactionCombo + ' · ' + SR.REACTIONS[key].name,
                C.elements.colors[b] || C.elements.colors[a] || '#ffd54f');
            const pitch = Math.min(1.5, 1 + this.reactionCombo * 0.06);
            if (!this.sfxReactionCd || this.sfxReactionCd <= 0) {
                SR.SFX && SR.SFX.reaction && SR.SFX.reaction(pitch);
                this.sfxReactionCd = SFX_REACTION_CD;
            }
            const reactionMult = this.hasPact('overload_element') ? 1.5 : 1;
            if (key === 'overload' || key === 'shock_spread') {
                this.addFx({ type: 'ring', x: enemy.x, y: enemy.y, r: 95,
                    color: C.elements.colors.lightning, life: 0.35, maxLife: 0.35 });
                this.forEachTarget((other) => {
                    if (dist(enemy, other) <= 95) {
                        this.damageEnemy(other, SR.normalDamageOf(this.stats) * 0.55 * reactionMult,
                            SR.REACTIONS[key].name, null, false, true);
                    }
                });
            } else if (key === 'corrosive_burn') {
                enemy.status.fire = C.elements.duration * 1.5;
                this.damageEnemy(enemy, SR.normalDamageOf(this.stats) * 0.4 * reactionMult,
                    SR.REACTIONS[key].name, null, false, true);
            } else if (key === 'brittle') {
                enemy.status.vulnerable = 4;
                this.addFloat(enemy.x, enemy.y - 30, '脆化 +20%', '#b57cff');
            }
        }

        damageEnemy(enemy, amount, source, element, crit, silent) {
            if (!enemy || enemy.hp <= 0) return;
            let dmg = amount;
            if (this.relicFlags.combo_resonance && this.reactionCombo > 0) {
                dmg *= 1 + Math.min(0.30, this.reactionCombo * 0.03);
            }
            if (this.mutation === 'flame_age' && (source === '灼烧' || element === 'fire')) {
                dmg *= 1.6;
            }
            // 地形机制：导电河道内雷电增伤并向周围敌人传导感电
            const pg = this.terrainAt(this.player.x, this.player.y);
            const pgDef = pg ? C.terrain.types[pg.type] : null;
            if (!silent && element === 'lightning' && pgDef && pgDef.conductive) {
                dmg *= C.terrain.mechanics.riverLightningMult;
                if (enemy.status && enemy.status.lightning <= 0) {
                    this.forEachTarget((other) => {
                        if (other !== enemy && dist(enemy, other) <= C.terrain.mechanics.conductRadius) {
                            this.damageEnemy(other, dmg * C.terrain.mechanics.conductDamageMult,
                                '河道导电', null, false, true);
                            if (other.status) other.status.lightning = C.elements.duration;
                        }
                    });
                }
            }
            if (enemy.isBoss) {
                this.applyDamageToBoss(dmg, source, element, crit, silent);
                return;
            }
            if (enemy.status.acidStacks > 0) dmg *= 1 + enemy.status.acidStacks * C.elements.acidDefPerStack;
            if (enemy.shield > 0 && !silent) {
                const absorbed = Math.min(enemy.shield, dmg);
                enemy.shield -= absorbed;
                dmg -= absorbed;
                if (enemy.shield <= 0 && enemy.isBoss && enemy.template && enemy.template.brokenDuration) {
                    enemy.brokenTimer = enemy.template.brokenDuration;
                    this.statsRuntime.shieldBroken = true;
                }
            }
            enemy.hp -= dmg;
            enemy.hitFlash = 0.12;
            this.statsRuntime.damageDealt += dmg;
            this.addDamageSource(source, dmg, false);
            if (!silent) {
                if (crit && (!this.sfxCritCd || this.sfxCritCd <= 0)) {
                    SR.SFX && SR.SFX.crit && SR.SFX.crit();
                    this.sfxCritCd = 0.12;
                }
                this.addFloat(enemy.x, enemy.y - enemy.radius - 6,
                    (crit ? '✦ ' : '') + Math.round(dmg), crit ? '#ffd54f' : '#ffffff');
                if (element) this.applyElement(enemy, element, false);
                this.healFromLifesteal(dmg);
            }
            if (enemy.hp <= 0) {
                if (enemy.isBoss) this.finishBoss();
                else this.killEnemy(enemy, source);
            }
        }

        applyDamageToBoss(amount, source, element, crit, silent) {
            const b = this.boss;
            if (!b || b.hp <= 0) return;
            const t = b.template;
            let dmg = amount;
            if (b.status.acidStacks > 0) dmg *= 1 + b.status.acidStacks * C.elements.acidDefPerStack;
            let dr = (t.dr || 0) * (b.drDownTimer > 0 ? 0.55 : 1);
            if (b.maxShield > 0 && b.shield > 0 && b.brokenTimer <= 0) dr = Math.max(dr, t.shieldDR || 0);
            if (b.brokenTimer > 0) dr = 0;
            dmg *= 1 - dr;
            if (b.shield > 0 && b.brokenTimer <= 0) {
                const absorbed = Math.min(b.shield, dmg);
                b.shield -= absorbed;
                dmg -= absorbed;
                if (b.shield <= 0) {
                    b.brokenTimer = t.brokenDuration || 5;
                    this.statsRuntime.shieldBroken = true;
                    this.setBanner('护盾击破！Boss 易伤', 1.8);
                    SR.SFX && SR.SFX.shieldBreak && SR.SFX.shieldBreak();
                }
            }
            b.hp -= dmg;
            b.hitFlash = 0.12;
            this.statsRuntime.damageDealt += dmg;
            this.addDamageSource(source, dmg, false);
            if (!silent) {
                this.addFloat(b.x, b.y - b.radius - 12, (crit ? '✦ ' : '') + Math.round(dmg),
                    crit ? '#ffd54f' : '#ffffff');
                if (element) this.applyElement(b, element, false);
                this.healFromLifesteal(dmg);
            }
            if (b.hp <= 0) this.finishBoss();
        }

        /* 吸血：单次 ≤5% 最大生命，全局累计 ≤20% 最大生命 */
        healFromLifesteal(damage) {
            if (!this.stats.lifesteal || this.lifestealBudget <= 0 || damage <= 0) return;
            const p = this.player;
            if (p.hp >= p.maxHp) return;
            const heal = Math.min(damage * this.stats.lifesteal,
                p.maxHp * C.stats.lifestealSingleCap, this.lifestealBudget, p.maxHp - p.hp);
            if (heal <= 0) return;
            p.hp += heal;
            this.lifestealBudget -= heal;
            this.lifestealHealed += heal;
            this.addFloat(p.x, p.y - 24, '+' + heal.toFixed(1) + ' HP', '#7ee0a0');
        }

        applyDamageToPlayer(amount, source) {
            const p = this.player;
            if (p.invuln > 0 || this.phase === 'result') return;
            let dmg = Math.max(1, amount - (this.character.armor || 0));
            dmg *= 1 - (this.character.damageReduction || 0);
            const barrier = this.scrolls.find(function (s) { return s.def.drAdd; });
            if (barrier) dmg *= 1 - barrier.def.drAdd;
            const ground = this.terrainAt(p.x, p.y);
            const gdef = ground ? C.terrain.types[ground.type] : null;
            if (gdef && gdef.damageReduction) dmg *= 1 - gdef.damageReduction;
            if (this.relicFlags.low_hp_fury && p.hp < p.maxHp * 0.35) dmg *= 1.2;
            dmg = Math.max(1, dmg);
            p.hp -= dmg;
            p.invuln = C.player.invuln;
            p.hitFlash = 0.2;
            this.statsRuntime.damageTaken += dmg;
            this.addDamageSource(source, dmg, true);
            this.statsRuntime.recentTaken.push({ time: this.runTime, source: source, value: dmg });
            this.addFloat(p.x, p.y - 24, '-' + Math.round(dmg), '#ff6b81');
            SR.SFX && SR.SFX.hurt && SR.SFX.hurt();
            if (p.hp <= 0) {
                p.hp = 0;
                this.statsRuntime.causeOfDeath = '被「' + source + '」击败';
                this.finishRun(false);
            }
        }

        addDamageSource(source, amount, isTaken) {
            if (!source) return;
            const key = (isTaken ? '承伤 · ' : '输出 · ') + source;
            this.statsRuntime.sources[key] = (this.statsRuntime.sources[key] || 0) + amount;
        }

        killEnemy(enemy, source) {
            this.statsRuntime.kills++;
            metaStat('totalKills', 1);
            this.addFx({ type: 'ring', x: enemy.x, y: enemy.y, r: enemy.radius * 2.4,
                color: enemy.color, life: 0.25, maxLife: 0.25 });
            const orbXp = Math.round(enemy.xp);
            if (this.relicFlags.ember_core) {
                this.hazards.push({ type: 'sun_field', x: enemy.x, y: enemy.y, r: 40,
                    damageMult: 0.35, element: 'fire', timeLeft: 1.0, tick: 0.2,
                    color: '#ff7a59' });
            }
            if (this.stats.magnet > 0) {
                this.countXpOrb();
                this.gainXp(orbXp);
                this.addFloat(enemy.x, enemy.y - 16, '磁铁吸附 +' + orbXp + ' XP', '#7bdff2');
            } else {
                this.pickups.push({ x: enemy.x, y: enemy.y, xp: orbXp, radius: 7 });
            }
            if (this.quest && !this.quest.done && this.quest.def.type === 'kill') {
                this.quest.progress++;
                if (this.quest.progress >= this.quest.def.target) this.completeQuest();
            }
            if (enemy.isElite && enemy.affix === '分裂') {
                for (let i = 0; i < 2; ++i) {
                    this.spawnEnemy('mini', { x: enemy.x + (i ? 22 : -22), y: enemy.y }, false);
                }
            }
        }

        /* ---------- 拾取、遗物、卷轴与小游戏 ---------- */

        updateMagnet(dt) {
            if (this.stats.magnet > 0) {
                this.stats.magnet = Math.max(0, this.stats.magnet - dt);
                if (this.stats.magnet <= 0) this.magnetRadius = 0;
            }
        }

        updatePickups(dt) {
            const p = this.player;
            const magnetActive = this.stats.magnet > 0;
            const magnet = magnetActive ? (this.magnetRadius || C.stats.magnetBaseRadius) : C.player.xpAbsorbRadius;
            for (const orb of this.pickups) {
                const d = dist(orb, p);
                if (d < magnet) {
                    const a = Math.atan2(p.y - orb.y, p.x - orb.x);
                    const pull = magnetActive ? 720 + (magnet - d) * 2.5 : 150 + (magnet - d) * 1.6;
                    orb.x += Math.cos(a) * pull * dt;
                    orb.y += Math.sin(a) * pull * dt;
                }
                if (d <= p.radius + orb.radius + 4) {
                    orb.taken = true;
                    this.countXpOrb();
                    this.gainXp(orb.xp);
                    SR.SFX && SR.SFX.pickup && SR.SFX.pickup();
                }
            }
            this.pickups = this.pickups.filter(function (o) { return !o.taken; });

            const chest = this.props.chest;
            if (chest && !chest.opened && dist(chest, p) < chest.radius + p.radius + 14) {
                this.props.chest = null; // 拾取后消失，冷却结束再刷新
                this.chestRespawn = C.bonuses.chestRespawn;
                this.openRelic(chest);
            }
            const scroll = this.props.scroll;
            if (scroll && !scroll.taken && dist(scroll, p) < scroll.radius + p.radius + 10) {
                scroll.taken = true;
                this.pickScroll(scroll);
            }
            for (const b of this.props.braziers) {
                if (!b.lit && dist(b, p) < b.radius + p.radius + 22) {
                    b.lit = true;
                    this.addFloat(b.x, b.y - 22, '火盆点亮', '#ffbe4f');
                    SR.SFX && SR.SFX.reaction && SR.SFX.reaction();
                }
            }
            const orb = this.props.orb;
            const goal = this.props.orbGoal;
            if (orb && goal && !goal.reached) {
                const d = dist(orb, p);
                if (d < orb.radius + p.radius + 6) {
                    const a = Math.atan2(orb.y - p.y, orb.x - p.x);
                    orb.vx += Math.cos(a) * 320 * dt;
                    orb.vy += Math.sin(a) * 320 * dt;
                }
                orb.vx *= Math.pow(0.25, dt);
                orb.vy *= Math.pow(0.25, dt);
                orb.x += orb.vx * dt;
                orb.y += orb.vy * dt;
                // 光球同样受石头阻挡，不能穿进岩石（撞石前减速并沿表面滑出）
                if (this.insideObstacle(orb.x + orb.vx * dt * 2, orb.y + orb.vy * dt * 2,
                    orb.radius + 2)) {
                    orb.vx *= 0.25;
                    orb.vy *= 0.25;
                }
                this.collideObstacles(orb, orb.radius);
                if (dist(orb, goal) < goal.radius) {
                    goal.reached = true;
                    this.addFloat(goal.x, goal.y - 26, '光球入阵！', '#ffd54f');
                }
            }
        }

        // 规则型遗物的 effect 分发：只设置 relicFlags 与对应运行时状态，不借用 stat 字段
        applyRelicEffect(relic) {
            this.relicFlags[relic.effect] = true;
            if (relic.effect === 'blood_pact') {
                this.player.maxHp = Math.max(1, Math.round(this.player.maxHp * 0.80));
                this.player.hp = Math.min(this.player.hp, this.player.maxHp);
                this.stats.lifesteal = Math.min(C.stats.lifestealCap, this.stats.lifesteal + 0.08);
                this.lifestealBudget = Math.min(this.lifestealBudget,
                    this.player.maxHp * C.stats.lifestealCardBudget);
            }
            if (relic.effect === 'xp_convert') {
                this.xpOrbCount = 0;
                this.forcedCritCharges = 0;
            }
            this.unlockMetaAchievement('rule_relic');
        }

        grantRelic(relic, chest) {
            this.relics.push(relic);
            metaCodex('relic', relic.id, this);
            metaStat('relicsOpened', 1);
            if (relic.hpAdd) {
                this.player.maxHp += relic.hpAdd;
                this.player.hp = Math.min(this.player.maxHp, this.player.hp + relic.hpAdd);
                this.lifestealBudget = Math.min(this.player.maxHp * C.stats.lifestealCardBudget,
                    this.lifestealBudget + relic.hpAdd * C.stats.lifestealCardBudget);
            }
            if (relic.stat) {
                const before = this.stats[relic.stat];
                this.stats[relic.stat] = relic.mult ? before * relic.mult : before + relic.add;
                if (relic.stat === 'critRate') this.stats.critRate = Math.min(C.stats.critRateCap, this.stats.critRate);
                if (relic.stat === 'attackIntervalMult') {
                    this.stats.attackIntervalMult = Math.max(C.stats.attackIntervalMultMin, this.stats.attackIntervalMult);
                }
            }
            if (relic.effect) this.applyRelicEffect(relic);
            SR.SFX && SR.SFX.levelup && SR.SFX.levelup();
        }

        openRelic(chest) {
            const cursed = !!chest.cursed;
            const pool = cursed
                ? C.bonuses.relics.filter(function (r) {
                    return C.bonuses.cursedRelicPool.indexOf(r.id) >= 0;
                }) : C.bonuses.relics;
            const relic = this.rng.pick(pool.length ? pool : C.bonuses.relics);
            this.grantRelic(relic, chest);
            if (cursed) {
                metaStat('curseChests', 1);
                this.unlockMetaAchievement('cursed_chest');
                this.curseWavesLeft = C.bonuses.curseWaveCount;
                this.curseWaveMult = this.relicFlags.curse_ward ? 1.10 : C.bonuses.curseWaveMult;
                const cursePct = Math.round((this.curseWaveMult - 1) * 100);
                this.setBanner('诅咒宝箱：' + relic.icon + ' ' + relic.name + '（' + relic.desc +
                    '）· 接下来 ' + this.curseWavesLeft + ' 波怪潮 +' + cursePct + '%', 2.8);
                this.addFloat(chest.x, chest.y - 32,
                    '诅咒代价：怪潮 +' + cursePct + '% ×' + this.curseWavesLeft + ' · 遗物 +', '#d46bff');
                if (this.relicFlags.curse_ward) {
                    const picks = this.rng.shuffle(C.bonuses.relics.filter(function (r) {
                        return !r.effect;
                    })).slice(0, 2);
                    this.pendingChoices.push({ type: 'relic', options: picks });
                    this.setBanner('诅咒免疫生效：怪潮 +10% · 2 件遗物二选一已加入右上角悬浮窗', 2.4);
                }
            } else {
                this.setBanner('遗物获得：' + relic.icon + ' ' + relic.name + '（' + relic.desc + '）', 2.4);
            }
        }

        // 诅咒免疫附加的 2 件遗物二选一（非打断式，进入右上角 pendingChoices 队列）
        openRelicChoices(options) {
            this.relicChoices = (options && options.length ? options : []).slice();
            if (!this.relicChoices.length) return false;
            this.phase = 'relic';
            this.emit();
            return true;
        }

        chooseRelic(index) {
            if (this.phase !== 'relic' || !this.relicChoices[index]) return;
            const relic = this.relicChoices[index];
            this.grantRelic(relic, null);
            this.setBanner('诅咒免疫二选一：' + relic.icon + ' ' + relic.name + '（' + relic.desc + '）', 2.4);
            this.relicChoices = [];
            this.phase = 'playing';
            this.emit();
        }

        pickScroll(scroll) {
            const def = this.rng.pick(C.bonuses.scrolls);
            this.scrolls.push({ def: def, timeLeft: def.duration });
            this.setBanner('临时增益：' + def.name + '（' + def.desc + '）', 2.0);
        }

        updateScrolls(dt) {
            for (const s of this.scrolls) s.timeLeft -= dt;
            this.scrolls = this.scrolls.filter(function (s) { return s.timeLeft > 0; });
        }

        /* ---------- 升级、抽卡、元素、融合、单法术契约 ---------- */

        increaseMaxHpOnLevel() {
            const gain = Math.round(Math.round(C.player.baseHp * this.character.hpMult) * C.player.hpPerLevel);
            this.player.maxHp += gain;
            this.player.hp = Math.min(this.player.maxHp, this.player.hp + gain);
            // 吸血全局额度按最大生命的 20% 同步增长
            this.lifestealBudget = Math.min(this.player.maxHp * C.stats.lifestealCardBudget,
                this.lifestealBudget + gain * C.stats.lifestealCardBudget);
        }

        gainXp(amount) {
            if (this.phase === 'result') return;
            this.player.xp += amount * this.xpMultiplier();
            while (this.player.xp >= this.player.nextXp && this.player.level < 99) {
                this.player.xp -= this.player.nextXp;
                this.player.level++;
                this.player.nextXp = SR.xpForLevel(this.player.level);
                this.increaseMaxHpOnLevel();
                this.spellLevel++;
                if (this.mutation === 'element_boon' && this.player.level === 3 && this.elements.length < 2) {
                    const picks = this.rng.shuffle(Object.keys(SR.ELEMENTS)).slice(0, 2);
                    for (const id of picks) {
                        this.elements.push(id);
                        metaCodex('element', id, this);
                    }
                    this.setBanner('元素丰饶：直接铭刻 ' + picks.map(function (id) {
                        return SR.ELEMENTS[id].name;
                    }).join(' + '), 2.6);
                }
                // 不强制弹窗打断游戏：在右上角悬浮窗累积待领取选择
                this.pendingChoices.push({ type: 'upgrade', context: 'level' });
                if (C.elements.choiceLevels.indexOf(this.player.level) >= 0 && this.elements.length < 2) {
                    this.pendingChoices.push({ type: 'element', context: 'level' });
                }
                if (C.fusion.levels.indexOf(this.player.level) >= 0 && this.fusions.length < C.fusion.maxFusions) {
                    this.pendingChoices.push({ type: 'fusion', context: 'level' });
                }
                if (this.spellLevel >= C.contract.spellLevel && !this.contract) this.unlockContract();
                this.setBanner('升级！Lv.' + this.player.level + ' · 点击右上角悬浮窗领取卡牌', 1.8);
                SR.SFX && SR.SFX.levelup && SR.SFX.levelup();
            }
            this.emit();
        }

        unlockContract() {
            this.contract = true;
            this.unlockMetaAchievement('contract');
            this.setBanner('✦ 单法术契约达成！' + C.weapons[this.character.weaponId].name +
                ' 伤害 ×' + C.contract.damageMult + '，冷却 ×' + C.contract.cooldownMult, 3.2);
        }

        /* 点击右上角悬浮窗后，才暂停游戏并打开对应选择页 */
        openPendingChoice() {
            if (this.phase !== 'playing' || !this.pendingChoices.length) return false;
            const next = this.pendingChoices.shift();
            if (next.type === 'upgrade') this.openUpgradeChoices(next.context);
            else if (next.type === 'element') this.openElementChoices();
            else if (next.type === 'fusion') this.openFusionChoices();
            else if (next.type === 'relic') this.openRelicChoices(next.options);
            return true;
        }

        openUpgradeChoices(context) {
            this.upgradeContext = context || 'level';
            this.upgradeChoices = SR.drawUpgradeOptions(this.rng, this.stats, this.stats.luck,
                this.signatureChoice, this.upgradeCardCount(), this.cardDrawOptions());
            this.phase = 'upgrade';
            this.emit();
        }

        chooseUpgrade(index) {
            if (this.phase !== 'upgrade' || !this.upgradeChoices[index]) return;
            const card = this.upgradeChoices[index];
            if (card.kind === 'signature') {
                this.signatureChoice = card.id;
                this.setBanner('✦ 流派确立：' + card.statName + ' · 另一分支本局不再刷新', 2.4);
            } else {
                this.stats[card.statKey] = card.after;
                if (card.statKey === 'critRate') {
                    this.stats.critRate = Math.min(C.stats.critRateCap, this.stats.critRate);
                }
                if (card.statKey === 'attackIntervalMult') {
                    this.stats.attackIntervalMult = Math.max(C.stats.attackIntervalMultMin,
                        this.stats.attackIntervalMult);
                }
                if (card.statKey === 'lifesteal') {
                    this.stats.lifesteal = Math.min(C.stats.lifestealCap, this.stats.lifesteal);
                }
                if (card.statKey === 'magnet') {
                    this.magnetRadius = Math.round(C.stats.magnetBaseRadius * (1 + card.inc));
                    this.setBanner('🧲 磁铁激活 ' + C.stats.magnetDuration + ' 秒 · 吸附半径 ' +
                        this.magnetRadius + 'px', 2.0);
                }
            }
            this.cards.push(card);
            if (this.cards.length >= 30) this.unlockMetaAchievement('inspiration');
            SR.SFX && SR.SFX.card && SR.SFX.card();
            if (card.statKey === 'magnet') SR.SFX && SR.SFX.magnet && SR.SFX.magnet();
            this.addFloat(this.player.x, this.player.y - 36,
                card.kind === 'signature' ? '✦ ' + card.statName
                    : card.statName + ' ' + SR.formatStatDelta(card.statKey, card.delta), card.tier.border);
            this.upgradeChoices = [];
            this.phase = 'playing';
            this.emit();
        }

        refreshUpgrades() {
            if (this.phase !== 'upgrade' || this.refreshLeft <= 0) return;
            this.refreshLeft--;
            this.upgradeChoices = SR.drawUpgradeOptions(this.rng, this.stats, this.stats.luck,
                this.signatureChoice, this.upgradeCardCount(), this.cardDrawOptions());
            this.emit();
        }

        /* 每次仅刷 3 张元素卡，已铭刻过的元素不再出现 */
        openElementChoices() {
            const pool = this.rng.shuffle(Object.keys(SR.ELEMENTS).filter((id) => {
                return this.elements.indexOf(id) < 0;
            })).slice(0, 3);
            this.elementChoices = pool.map(function (id) {
                return Object.assign({ id: id }, SR.ELEMENTS[id]);
            });
            this.phase = 'element';
            this.emit();
        }

        chooseElement(index) {
            if (this.phase !== 'element' || !this.elementChoices[index]) return;
            const el = this.elementChoices[index];
            this.elements.push(el.id);
            metaCodex('element', el.id, this);
            this.setBanner('元素铭刻：' + el.name + '（' + el.status + '）', 2.0);
            this.elementChoices = [];
            this.phase = 'playing';
            this.emit();
        }

        openFusionChoices() {
            this.fusionChoices = C.fusion.options.slice();
            this.phase = 'fusion';
            this.emit();
        }

        chooseFusion(index) {
            if (this.phase !== 'fusion' || !this.fusionChoices[index]) return;
            const f = this.fusionChoices[index];
            this.fusions.push(f.id);
            metaCodex('fusion', f.id);
            this.setBanner('元素融合：' + f.name, 2.2);
            this.fusionChoices = [];
            this.phase = 'playing';
            this.emit();
        }

        /* ---------- 主循环 ---------- */

        update(dt) {
            dt = Math.min(0.05, Math.max(0, dt || 0));
            this.updateEffects(dt);
            this.updateBanner(dt);
            if (this.paused || this.phase !== 'playing') return;
            this.runTime += dt;
            this.roomTime += dt;
            if (this.statsRuntime.damageTaken <= 0 && this.runTime >= 180) this.unlockMetaAchievement('untouched_3m');
            if (this.endlessMode && this.runTime >= 300) this.unlockMetaAchievement('endless_5m');
            if (this.reactionCombo > 0) {
                this.reactionComboTimer = Math.max(0, this.reactionComboTimer - dt);
                if (this.reactionComboTimer <= 0) this.reactionCombo = 0;
            }
            // 首领出现到被击杀的时间不计入下一个首领的出现倒计时
            if (this.boss) this.bossTime += dt;
            else this.stageClock += dt;
            this.updatePlayer(dt);
            this.updateTerrain(dt);
            this.updateMagnet(dt);
            this.updateScrolls(dt);
            this.updateAutoAttack(dt);
            this.updateWaves(dt);
            this.updateEnemies(dt);
            if (this.boss) this.updateBoss(dt);
            this.updateMeteors(dt);
            this.updatePendingBlasts(dt);
            this.updateHazards(dt);
            this.updateProjectiles(dt);
            this.updatePickups(dt);
            this.updateQuest(dt);
            this.updateProps(dt);
            this.checkBossSchedule();
        }

        updateEffects(dt) {
            this.sfxCritCd = Math.max(0, (this.sfxCritCd || 0) - dt);
            this.sfxReactionCd = Math.max(0, (this.sfxReactionCd || 0) - dt);
            this.reactionComboCd = Math.max(0, (this.reactionComboCd || 0) - dt);
            this.reactionFlash = Math.max(0, (this.reactionFlash || 0) - dt);
            for (const f of this.floats) {
                f.life -= dt;
                f.y -= 28 * dt;
            }
            this.floats = this.floats.filter(function (f) { return f.life > 0; });
            for (const x of this.fx) x.life -= dt;
            this.fx = this.fx.filter(function (x) { return x.life > 0; });
            if (this.mutation === 'flame_age' && !this.paused && this.phase === 'playing') {
                this.mutationBurnTimer += dt;
                while (this.mutationBurnTimer >= 1) {
                    this.mutationBurnTimer -= 1;
                    this.applyDamageToPlayer(1, '烈焰时代灼烧');
                    if (this.phase === 'result') break;
                }
            }
        }

        updateBanner(dt) {
            if (this.banner) {
                this.banner.life -= dt;
                if (this.banner.life <= 0) this.banner = null;
            }
            if (this.notice) {
                this.noticeTime = (this.noticeTime || 0) - dt;
                if (this.noticeTime <= 0) this.notice = null;
            }
        }

        finishRun(won) {
            if (this.phase === 'result') return;
            this.phase = 'result';
            if (won) this.statsRuntime.causeOfDeath = '主动结算通关';
            SR.Platform && SR.Platform.clearSnapshot(); // 死亡或通关后立即清除局内快照，禁止复活 / 跨局继承
            const info = SR.Meta ? SR.Meta.recordRun(this.resultSummary(), this) : { newAchievements: [] };
            const merged = this.runAchievements.slice();
            for (const id of (info.newAchievements || [])) {
                if (merged.indexOf(id) < 0) merged.push(id);
            }
            this.metaRunInfo = Object.assign({}, info, { newAchievements: merged });
            this.emit();
        }

        addFloat(x, y, text, color) {
            if (this.floats.length > 120) this.floats.shift();
            this.floats.push({ x: x, y: y, text: String(text), color: color || '#ffffff', life: 0.9, maxLife: 0.9 });
        }

        addFx(fx) {
            if (this.fx.length >= FX_LIMIT) this.fx.shift();
            this.fx.push(fx);
        }

        setBanner(text, duration) {
            this.banner = { text: text, life: duration || 1.6 };
        }

        notify(text, duration) {
            this.notice = text;
            this.noticeTime = duration || 2.2;
        }

        emit() {
            if (this.onChange) this.onChange(this);
        }

        unlockMetaAchievement(id) {
            if (SR.Platform && SR.Platform.unlockAchievement(id)) {
                this.runAchievements.push(id);
            }
        }

        resultSummary() {
            const r = this.statsRuntime;
            const recent = r.recentTaken.filter(function (x) { return x.time > this.runTime - 5; }, this);
            const bySource = {};
            for (const x of recent) bySource[x.source] = (bySource[x.source] || 0) + x.value;
            const top = Object.keys(bySource).sort(function (a, b) { return bySource[b] - bySource[a]; })[0] || '无';
            return {
                cleared: r.causeOfDeath === '主动结算通关',
                causeOfDeath: r.causeOfDeath || '存活中',
                character: this.character.name + '（' + this.character.title + '）',
                theme: this.theme.name,
                seed: this.seedText,
                time: this.runTime,
                kills: r.kills,
                level: this.player.level,
                spellLevel: this.spellLevel,
                dps: this.runTime > 0 ? r.damageDealt / this.runTime : 0,
                damageDealt: Math.round(r.damageDealt),
                damageTaken: Math.round(r.damageTaken),
                topRecentSource: top,
                questsCompleted: r.questsCompleted,
                reactions: r.reactions,
                conflicts: r.conflicts,
                maxReactionCombo: r.maxReactionCombo || 0,
                bossType: r.bossType || '未抵达',
                bossPhase: r.bossPhase,
                clearedBosses: this.clearedBosses,
                stage: this.stageIndex + 1,
                usedBosses: this.usedBossIds.length,
                signatureChoice: this.signatureChoice,
                newAchievements: (this.metaRunInfo && this.metaRunInfo.newAchievements) || [],
                dailyBest: (this.metaRunInfo && this.metaRunInfo.dailyBest) ||
                    (SR.Meta && /^D-\d{8}$/.test(this.seedText) ? SR.Meta.getDailyBest(this.seedText) : null),
                isNewDailyBest: !!(this.metaRunInfo && this.metaRunInfo.isNewDailyBest),
                isNewCharBest: !!(this.metaRunInfo && this.metaRunInfo.isNewCharBest),
                shieldBroken: r.shieldBroken,
                enraged: r.enraged,
                endlessFloors: this.endlessCycle,
                sources: Object.keys(r.sources).map(function (k) {
                    return { name: k, value: Math.round(r.sources[k]) };
                }).sort(function (a, b) { return b.value - a.value; }).slice(0, 8),
                stats: Object.assign({}, this.stats),
                elements: this.elements.slice(),
                fusions: this.fusions.slice(),
                contract: this.contract,
                relics: this.relics.slice(),
                cards: this.cards.slice(),
                mutation: this.mutation,
                mutationName: (C.mutations.find(function (m) { return m.id === this.mutation; }, this) || {}).name || '标准（无变异）',
                stagePacts: this.stagePacts.slice(),
                pactNames: this.stagePacts.map(function (id) {
                    const p = C.stagePacts.find(function (x) { return x.id === id; });
                    return p ? p.name : id;
                }),
            };
        }

        /* ---------- 局内暂停快照（仅主动保存当前局，死亡 / 通关立即清除） ---------- */

        snapshot() {
            const data = {
                version: SNAPSHOT_VERSION,
                savedAt: Date.now(),
                characterId: this.character.id,
                themeId: this.map.id,
                attackMode: this.attackMode,
                rngState: this.rng.getState(),
            };
            for (const key of Object.keys(this)) {
                if (SNAPSHOT_SKIP[key]) continue;
                data[key] = this[key];
            }
            return JSON.parse(JSON.stringify(data));
        }

        restore(data) {
            if (!SR.Game.isValidSnapshot(data)) return false;
            // v1 旧快照迁移：补齐第五批新字段，不判为损坏（不消耗 rng）
            if (data.version === 1) {
                data.relicFlags = data.relicFlags || {};
                data.stagePacts = data.stagePacts || [];
                data.mutation = data.mutation || null;
                data.stagePactChoices = data.stagePactChoices || [];
                data.pactSelected = data.pactSelected !== false;
                data.pactStep = data.pactStep || 0;
                data.xpOrbCount = data.xpOrbCount || 0;
                data.forcedCritCharges = data.forcedCritCharges || 0;
                data.mutationBurnTimer = data.mutationBurnTimer || 0;
                data.relicChoices = data.relicChoices || [];
                data.endlessPact = !!data.endlessPact;
                data.version = SNAPSHOT_VERSION;
                data.migratedFromV1 = true;
            }
            const ch = C.characters.find(function (c) { return c.id === data.characterId; }) || C.characters[0];
            const mapId = C.dungeon.themes[data.themeId] ? data.themeId : C.dungeon.mapOrder[0];
            this.mutation = data.mutation || null;
            this.character = ch;
            this.theme = C.dungeon.themes[mapId];
            this.map = this.theme;
            this.attackMode = data.attackMode || this.character.attackType;
            this.rng = SR.createRng(SR.hashSeed(data.seedText + '|' + ch.id + '|' + mapId));
            this.rng.setState(data.rngState);
            this.input = {
                up: false, down: false, left: false, right: false,
                dash: false, pointerDown: false, aim: null, stickX: 0, stickY: 0,
            };
            for (const key of Object.keys(this)) {
                if (SNAPSHOT_SKIP[key] || key === 'version' || key === 'savedAt' ||
                    key === 'characterId' || key === 'themeId' || key === 'attackMode' ||
                    key === 'rngState') continue;
                if (Object.prototype.hasOwnProperty.call(data, key)) {
                    this[key] = JSON.parse(JSON.stringify(data[key]));
                }
            }
            // 地形由独立派生 RNG 决定，恢复时按当前关卡与房间确定性重建（不消耗主 rng）
            this.buildTerrain();
            this.paused = false;
            this.emit();
            return true;
        }
    }

    function eIsHardShell(affix) { return affix === '硬壳'; }

    Game.SNAPSHOT_KEY = SNAPSHOT_KEY;
    Game.SNAPSHOT_VERSION = SNAPSHOT_VERSION;
    Game.SEPARATION_CELL = SEPARATION_CELL;
    Game.SFX_REACTION_CD = SFX_REACTION_CD;
    Game.REACTION_COMBO_CD = REACTION_COMBO_CD;
    Game.FX_LIMIT = FX_LIMIT;
    Game.isValidSnapshot = function (data) {
        return !!(data && (data.version === SNAPSHOT_VERSION || data.version === 1) &&
            typeof data.seedText === 'string' && typeof data.rngState === 'number' &&
            data.player && data.stats && data.statsRuntime);
    };
    Game.loadSnapshot = function () {
        try {
            if (typeof localStorage === 'undefined') return null;
            const raw = localStorage.getItem(SNAPSHOT_KEY);
            if (!raw) return null;
            const data = JSON.parse(raw);
            return Game.isValidSnapshot(data) ? data : null;
        } catch (_) { return null; }
    };
    Game.saveSnapshot = function (game) {
        if (!game || game.phase === 'result') return false;
        try {
            if (typeof localStorage === 'undefined') return false;
            localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(game.snapshot()));
            return true;
        } catch (_) { return false; }
    };
    Game.clearSnapshot = function () {
        try {
            if (typeof localStorage !== 'undefined') localStorage.removeItem(SNAPSHOT_KEY);
        } catch (_) {}
    };

    SR.Game = Game;
})(window.SR);
