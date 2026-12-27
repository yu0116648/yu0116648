/* 核心引擎：自动攻击、属性成长、卡牌抽取、元素融合、任务与局内增益 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const C = SR.CONFIG;
    const clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };
    const dist = function (a, b) { return Math.hypot(a.x - b.x, a.y - b.y); };

    class Game {
        constructor(options, onChange) {
            options = options || {};
            this.onChange = onChange || function () {};
            this.seedText = String(options.seed || '20261226');
            const mapId = options.themeId && C.dungeon.themes[options.themeId]
                ? options.themeId : C.dungeon.mapOrder[0];
            this.rng = SR.createRng(SR.hashSeed(this.seedText + '|' + (options.characterId || 'reginald')
                + '|' + mapId));
            this.character = C.characters.find(function (c) { return c.id === options.characterId; }) || C.characters[0];
            this.theme = C.dungeon.themes[mapId];
            this.map = this.theme;

            this.stats = Object.assign({}, C.stats);
            const talent = this.character.talentStats || {};
            for (const key of Object.keys(talent)) this.stats[key] += talent[key];
            this.stats.critRate = clamp(this.stats.critRate, 0, C.stats.critRateCap);
            this.stats.cdr = clamp(this.stats.cdr, 0, C.stats.cdrCap);
            this.magnetRadius = 0;          // 磁铁卡激活时的吸附半径

            this.attackMode = options.attackMode || this.character.attackType;
            this.spellLevel = 1;
            this.attackTimer = 0;
            this.swingCount = 0;
            this.elements = [];             // 5 级 / 15 级各选一次，共两次
            this.fusions = [];              // 7 级 / 14 级各融合一次，最多两次
            this.contract = false;
            this.relics = [];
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
                dash: false, pointerDown: false, aim: null,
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
            this.stage = 'waves';               // waves -> mini_boss -> waves2 -> boss
            this.wave = 1;
            this.waveTimer = 0;
            this.waveSpawned = 0;
            this.waveTarget = 0;
            this.chestRespawn = 0;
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
            this.portals = [];
            this.props = { chest: null, scroll: null, braziers: [], orb: null, orbGoal: null };
            this.zone = null;
            this.quest = null;
            this.boss = null;
            this.statsRuntime = {
                kills: 0, damageDealt: 0, damageTaken: 0, questsCompleted: 0,
                reactions: {}, conflicts: 0, sources: {}, recentTaken: [],
                bossType: '', bossPhase: 0, shieldBroken: false, enraged: false, causeOfDeath: '',
            };

            this.roomType = this.roomKindFor();
            this.enterRoom(this.roomType, true);
        }

        /* ---------- 房间与地形 ---------- */

        roomKindFor() {
            // 每张地图 2 房：首房带任务或精英额外奖励，次房为纯战斗房
            if (this.roomInFloor === 1) {
                return this.mapIndex % 2 === 0 ? 'quest' : 'elite';
            }
            return 'combat';
        }

        mapDifficulty() {
            return this.map.difficulty * (1 + this.endlessCycle * C.endless.difficultyPerCycle);
        }

        enterRoom(type, initial) {
            this.theme = this.map;
            this.roomType = type;
            this.roomTime = 0;
            this.spawnAccumulator = 0;
            this.surge = null;
            this.enemies = [];
            this.projectiles = [];
            this.pickups = [];
            this.floats = [];
            this.fx = [];
            this.portals = [];
            this.boss = null;
            this.quest = null;
            this.props = { chest: null, scroll: null, braziers: [], orb: null, orbGoal: null };
            this.zone = null;
            this.chestRespawn = 0;
            this.buildObstacles();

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
            this.setBanner(this.map.name + ' · 第 ' + this.roomInFloor + '/' + C.dungeon.roomsPerMap +
                ' 房 · 第 1/' + C.dungeon.wavesPerPhase + ' 波怪潮', 1.8);
            this.emit();
        }

        spawnChest() {
            const t = C.canvas.wallThickness;
            const w = C.canvas.roomWidth;
            const h = C.canvas.roomHeight;
            const spot = this.findFreeSpot(t + 100, w - t - 100, t + 100, h - t - 100, 28);
            if (spot) this.props.chest = { x: spot.x, y: spot.y, radius: 24, opened: false, label: '遗物宝箱' };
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
            const n = C.dungeon.wavesPerPhase;
            this.waveTarget = Math.max(4, Math.round((4 + this.wave * 1.6) *
                this.map.waveMult * (1 + this.endlessCycle * 0.2)));
            if (this.wave === 1 && this.stage === 'waves') {
                this.setBanner(this.map.name + ' · 第 1/' + n + ' 波怪潮', 1.4);
            } else {
                this.setBanner('第 ' + this.wave + '/' + n + ' 波怪潮', 1.2);
            }
        }

        updateWaves(dt) {
            if (this.phase !== 'playing') return;
            this.waveTimer += dt;
            const rate = C.spawn.waveSpawnRate * this.map.waveMult;
            this.spawnAccumulator += rate * dt;
            while (this.spawnAccumulator >= 1 && this.waveSpawned < this.waveTarget) {
                this.spawnAccumulator -= 1;
                if (this.enemies.length >= C.spawn.maxOnScreen) break;
                const elite = this.wave === C.dungeon.wavesPerPhase && this.rng.chance(0.14);
                if (this.spawnEnemyFromEdge(this.pickEnemyType(), elite)) this.waveSpawned++;
            }
            if (this.waveSpawned >= this.waveTarget &&
                (this.enemies.length === 0 || this.waveTimer >= C.spawn.waveDurationCap)) {
                this.advanceWave();
            }
        }

        advanceWave() {
            if (this.wave < C.dungeon.wavesPerPhase) {
                this.wave++;
                this.startWave();
                return;
            }
            this.startBoss(this.stage === 'waves');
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

        nextRoom() {
            if (this.phase !== 'room_clear') return;
            this.roomInFloor++;
            this.player.hp = Math.min(this.player.maxHp,
                this.player.hp + Math.round(this.player.maxHp * 0.15));
            this.phase = 'playing';
            this.roomType = this.roomKindFor();
            this.enterRoom(this.roomType, false);
        }

        nextMap() {
            if (this.phase !== 'map_clear') return;
            this.mapIndex++;
            if (this.mapIndex >= C.dungeon.floors) {
                this.continueEndless();
                return;
            }
            this.floor = this.mapIndex + 1;
            this.roomInFloor = 1;
            this.map = C.dungeon.themes[C.dungeon.mapOrder[this.mapIndex]];
            this.player.hp = Math.min(this.player.maxHp,
                this.player.hp + Math.round(this.player.maxHp * 0.25));
            this.phase = 'playing';
            this.roomType = this.roomKindFor();
            this.enterRoom(this.roomType, false);
            this.setBanner('新地图：' + this.map.name + ' · 难度 ×' + this.mapDifficulty().toFixed(2), 2.4);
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
                const spots = [[cx - 130, cy - 90], [cx + 130, cy - 90], [cx, cy + 125]];
                for (let i = 0; i < def.target; ++i) {
                    const s = spots[i];
                    this.props.braziers.push({ x: s[0], y: s[1], radius: 20, lit: false });
                }
            } else if (def.type === 'orb') {
                this.props.orb = { x: cx - 150, y: cy + 110, vx: 0, vy: 0, radius: 20 };
                this.props.orbGoal = { x: cx + 150, y: cy - 110, radius: 42 };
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

        /* ---------- Boss ---------- */

        startBoss(mini) {
            const t = mini ? C.boss.mini
                : C.boss.templates[Math.floor(this.rng.next() * C.boss.templates.length)];
            this.stage = mini ? 'mini_boss' : 'boss';
            this.statsRuntime.bossType = t.name;
            const timeHp = 1 + this.runTime / 60 * C.scaling.hpPerMinute;
            const hpMult = mini
                ? this.mapDifficulty() * timeHp * (1 + this.endlessCycle * C.endless.bossHpPerCycle)
                : C.boss.baseHpScale * (1 + this.mapIndex * C.boss.hpPerFloor) * this.map.bossHpMult *
                  timeHp * (1 + this.endlessCycle * C.endless.bossHpPerCycle);
            const damageScale = mini
                ? this.map.bossDamageMult * (1 + this.endlessCycle * C.endless.difficultyPerCycle)
                : this.map.bossDamageMult * (1 + this.mapIndex * C.boss.damagePerFloor) *
                  (1 + this.endlessCycle * C.endless.difficultyPerCycle);
            const maxHp = Math.round(t.hp * hpMult);
            const cx = C.canvas.roomWidth / 2;
            const cy = C.canvas.roomHeight / 2;
            this.zone = {
                x: cx, y: cy, r: mini ? 240 : 320, type: 'boss',
                color: mini ? '#ffb04f' : '#ff5d73',
                label: mini ? '小 BOSS 领域' : '大 BOSS 结界',
            };
            this.boss = {
                isBoss: true, isMiniBoss: !!mini, template: t, x: cx, y: cy - 120, radius: t.radius,
                hp: maxHp, maxHp: maxHp,
                damageScale: damageScale,
                shield: Math.round((t.shield || 0) * hpMult),
                maxShield: Math.round((t.shield || 0) * hpMult),
                phase: 1, enraged: false, attackTimer: 1.4, homingTimer: t.homingInterval || 999,
                summonTimer: mini ? 999 : 12, brokenTimer: 0, drDownTimer: 0, facing: Math.PI / 2,
                status: this.makeStatus(), hitFlash: 0,
            };
            this.setBanner((mini ? '⚠ 小 BOSS · ' : '♛ 大 BOSS · ') + t.name + ' · ' + t.mechanic, 2.6);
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
                b.shield = Math.min(b.maxShield, b.shield + t.shieldRegen * dt);
            }
            if (!b.isMiniBoss && !b.enraged && this.roomTime >= C.boss.enrageTime * C.demoScale.bossEnrageTime) {
                b.enraged = true;
                this.statsRuntime.enraged = true;
                this.setBanner('Boss 狂暴！', 1.8);
            }
            if (!b.isMiniBoss && b.phase === 1 &&
                (this.roomTime >= C.boss.phase2Time || b.hp / b.maxHp <= t.phase2HpRatio)) {
                b.phase = 2;
                this.statsRuntime.bossPhase = 2;
                this.setBanner('Boss 进入阶段 2', 1.8);
            }

            const angle = Math.atan2(this.player.y - b.y, this.player.x - b.x);
            b.facing = angle;
            const speed = t.speed * (b.enraged ? 1.22 : 1);
            const d = dist(b, this.player);
            if (d > b.radius + this.player.radius + 26) {
                const nx = Math.cos(angle);
                const ny = Math.sin(angle);
                b.x += nx * speed * dt;
                b.y += ny * speed * dt;
                this.collideObstacles(b, b.radius);
                this.clampToRoom(b, b.radius);
            } else {
                this.applyDamageToPlayer(Math.round((t.damage || 11) * (b.damageScale || 1)), t.name);
            }

            const rate = (b.enraged ? C.boss.enrageAttackSpeedMult : 1) * (b.phase === 2 ? 1.2 : 1);
            b.attackTimer -= dt * rate;
            if (b.attackTimer <= 0) {
                b.attackTimer = t.attackInterval;
                this.bossAttack(b);
            }
            if (t.homingInterval) {
                b.homingTimer -= dt;
                if (b.homingTimer <= 0) {
                    b.homingTimer = t.homingInterval;
                    for (let i = 0; i < 3; ++i) {
                        this.spawnEnemyProjectile(b.x, b.y, this.player.x + (i - 1) * 60,
                            this.player.y, 175, Math.round(9 * (b.damageScale || 1)), '#ff7a59', true);
                    }
                }
            }
            if (!b.isMiniBoss) {
                b.summonTimer -= dt;
                if (b.summonTimer <= 0) {
                    b.summonTimer = this.rng.range(t.reinforceMin || 14, t.reinforceMax || 18);
                    const count = b.enraged && C.boss.enrageReinforceHalf !== false ? 2 : 3;
                    for (let i = 0; i < count; ++i) this.spawnEnemyFromEdge('slime');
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
                const base = this.boss.isMiniBoss ? C.boss.zoneMiniDamage : C.boss.zoneDamage;
                this.applyDamageToPlayer(Math.round(base * (this.boss.damageScale || 1)), 'BOSS 领域灼烧');
                this.addFloat(this.player.x, this.player.y - 42, '领域灼烧', '#ff6b81');
            }
        }

        bossAttack(b) {
            const t = b.template;
            const n = b.isMiniBoss ? 8 : (b.phase === 2 ? 14 : 10);
            const base = Math.atan2(this.player.y - b.y, this.player.x - b.x);
            for (let i = 0; i < n; ++i) {
                if (i === Math.floor(n / 2)) continue; // 留出可穿行缺口
                const a = base + (i / n) * Math.PI * 2;
                this.spawnEnemyProjectile(b.x, b.y, b.x + Math.cos(a) * 100,
                    b.y + Math.sin(a) * 100, 170, Math.round(8 * (b.damageScale || 1)), t.color, false);
            }
        }

        finishBoss() {
            if (!this.boss) return;
            const name = this.boss.template.name;
            const mini = this.boss.isMiniBoss;
            this.boss = null;
            this.enemies = [];
            this.projectiles = this.projectiles.filter(function (p) { return p.friendly; });
            if (mini) {
                this.zone = null;
                this.startPhase('waves2');
                this.setBanner('小 Boss「' + name + '」已击败 · 开启第二波 5 波怪潮！', 2.4);
                this.emit();
                return;
            }
            this.gainXp(140 * this.floor * (1 + this.endlessCycle * C.endless.difficultyPerCycle));
            this.setBanner('♛ 大 Boss「' + name + '」已击败！', 2.4);
            if (this.roomInFloor < C.dungeon.roomsPerMap) this.phase = 'room_clear';
            else if (this.mapIndex < C.dungeon.floors - 1) this.phase = 'map_clear';
            else this.phase = 'victory_choice';
            this.emit();
        }

        continueEndless() {
            this.endlessCycle++;
            this.mapIndex = 0;
            this.floor = 1;
            this.roomInFloor = 1;
            this.map = C.dungeon.themes[C.dungeon.mapOrder[0]];
            this.phase = 'playing';
            this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.round(this.player.maxHp * 0.3));
            this.roomType = this.roomKindFor();
            this.enterRoom(this.roomType, false);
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
            const sc = this.timeScale();
            const elite = !!isElite;
            const em = elite ? C.enemies.elite : {};
            const maxHp = Math.round(def.hp * sc.hp * (em.hpMult || 1));
            const e = {
                type: type, name: def.name, x: pos.x, y: pos.y,
                radius: def.radius * (em.radiusMult || 1),
                hp: maxHp, maxHp: maxHp,
                speed: def.speed * sc.speed,
                damage: def.damage * sc.damage * (em.damageMult || 1),
                xp: Math.round(def.xp * (em.xpMult || 1)),
                color: def.color, isElite: elite, affix: affix || (elite ? this.rng.pick(C.enemies.affixes) : ''),
                attackTimer: this.rng.range(0.4, def.attackInterval || 1.2),
                telegraphTimer: 0, chargeTimer: 0, chargeVx: 0, chargeVy: 0,
                shield: elite && eIsHardShell(affix) ? Math.round(maxHp * 0.35) : 0,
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
            if (this.attackMode === this.character.attackType) return this.character.weaponId;
            return this.attackMode === 'melee' ? 'iron_slash' : 'arcane_bolt';
        }

        toggleAttackMode() {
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
            const cdFactor = clamp(1 - this.stats.cdr, 1 - C.stats.cdrCap, 1);
            const scroll = this.scrolls.find(function (s) { return s.def.cooldownMult; });
            const scrollFactor = scroll ? scroll.def.cooldownMult : 1;
            const contractFactor = this.contract ? C.contract.cooldownMult : 1;
            return C.player.attackInterval * this.stats.attackIntervalMult * cdFactor * scrollFactor * contractFactor;
        }

        elementForHit() {
            if (!this.elements.length) return null;
            if (this.elements.length === 1) return this.elements[0];
            return this.elements[Math.floor(this.attackTimer * 1000 + this.swingCount) % this.elements.length];
        }

        computeHitDamage(isSignature, target) {
            let dmg = SR.normalDamageOf(this.stats);
            const crit = this.rng.next() < this.stats.critRate;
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

        allTargets() {
            return this.boss && this.boss.hp > 0 ? this.enemies.concat([this.boss]) : this.enemies;
        }

        updatePlayer(dt) {
            const p = this.player;
            const inp = this.input;
            p.invuln = Math.max(0, p.invuln - dt);
            p.hitFlash = Math.max(0, p.hitFlash - dt);
            p.recoil = Math.max(0, p.recoil - dt * 4);
            p.dashCd = Math.max(0, p.dashCd - dt);

            let dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
            let dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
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
                p.dashCd = C.player.dashCooldown;
                p.dashTimer = C.player.dashDuration;
                const dlen = len || 1;
                p.dashVx = (len ? dx : Math.cos(p.aimAngle)) * C.stats.moveSpeed * C.player.dashSpeedMult;
                p.dashVy = (len ? dy : Math.sin(p.aimAngle)) * C.stats.moveSpeed * C.player.dashSpeedMult;
                SR.SFX && SR.SFX.dash && SR.SFX.dash();
            }
            const scrollSpeed = this.scrolls.find(function (s) { return s.def.speedMult; });
            const speed = this.stats.moveSpeed * (scrollSpeed ? scrollSpeed.def.speedMult : 1);
            if (p.dashTimer > 0) {
                p.dashTimer -= dt;
                p.x += p.dashVx * dt;
                p.y += p.dashVy * dt;
            } else if (len > 0) {
                p.x += dx * speed * dt;
                p.y += dy * speed * dt;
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

        updateAutoAttack(dt) {
            this.attackTimer -= dt;
            if (this.manualMeleeMode()) {
                if (this.input.pointerDown && this.attackTimer <= 0) this.manualAttack();
                return;
            }
            if (this.attackTimer > 0) return;
            const weaponId = this.weaponForMode();
            const weapon = C.weapons[weaponId];
            const range = this.stats.attackRange * (weaponId === 'sun_pulse' ? 0.56 : 1);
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
                const count = 1 + (lv >= 5 ? 1 : 0) + (lv >= 10 ? 1 : 0) + (lv >= 15 ? 1 : 0);
                const spread = 0.22;
                for (let i = 0; i < count; ++i) {
                    const a = angle + (i - (count - 1) / 2) * spread;
                    this.spawnPlayerProjectile(p.x, p.y, a, 360, 1, element,
                        lv >= 8 ? 1 : 0, '星体法球', 8, { homing: true, signature: isSignature });
                }
            } else if (weaponId === 'arcane_greatsword') {
                this.swingCount++;
                const surge = this.swingCount % 3 === 0 ? 1.6 : 1;
                const radius = this.stats.attackRange * (0.62 + Math.min(0.18, lv * 0.007));
                this.fx.push({ type: 'arc', x: p.x, y: p.y, r: radius, angle: angle,
                    color: '#b8dcff', life: 0.28, maxLife: 0.28 });
                let hits = 0;
                for (const e of this.allTargets()) {
                    let inCone = true;
                    if (directed) {
                        const ea = Math.atan2(e.y - p.y, e.x - p.x);
                        inCone = Math.abs(Math.atan2(Math.sin(ea - angle), Math.cos(ea - angle))) <= 1.05;
                    }
                    if (inCone && dist(p, e) <= radius + e.radius) {
                        const hit = this.computeHitDamage(isSignature, e);
                        this.damageEnemy(e, hit.value * surge, '奥术阔剑', element, hit.crit);
                        hits++;
                        if (hits >= 3 + Math.floor(lv / 6)) break;
                    }
                }
            } else if (weaponId === 'sun_pulse') {
                const radius = this.stats.attackRange * (0.56 + Math.min(0.16, lv * 0.006));
                this.fx.push({ type: 'ring', x: p.x, y: p.y, r: radius, color: '#ffbe4f',
                    life: 0.35, maxLife: 0.35 });
                for (const e of this.allTargets()) {
                    if (dist(p, e) <= radius + e.radius) {
                        const hit = this.computeHitDamage(isSignature, e);
                        this.damageEnemy(e, hit.value * 1.35, '太阳脉冲', element, hit.crit);
                    }
                }
            } else if (weaponId === 'crescent_boomerang') {
                const count = lv >= 8 ? 2 : 1;
                for (let i = 0; i < count; ++i) {
                    const a = angle + (i - (count - 1) / 2) * 0.3;
                    this.spawnPlayerProjectile(p.x, p.y, a, 330, 1, element,
                        4 + Math.floor(lv / 5), '新月回旋镖', 10,
                        { boomerang: true, signature: isSignature, hitSet: [] });
                }
            } else if (weaponId === 'arcane_bolt') {
                this.spawnPlayerProjectile(p.x, p.y, angle, 420, 1, element, 0,
                    '基础魔弹', 7, { homing: false, signature: false });
            } else {
                const radius = this.stats.attackRange * 0.62;
                this.fx.push({ type: 'arc', x: p.x, y: p.y, r: radius, angle: angle,
                    color: '#e6ecf8', life: 0.22, maxLife: 0.22 });
                for (const e of this.allTargets()) {
                    const ea = Math.atan2(e.y - p.y, e.x - p.x);
                    let diff = Math.abs(Math.atan2(Math.sin(ea - angle), Math.cos(ea - angle)));
                    if (diff <= 1.05 && dist(p, e) <= radius + e.radius) {
                        const hit = this.computeHitDamage(false, e);
                        this.damageEnemy(e, hit.value, '铁制长剑', element, hit.crit);
                    }
                }
            }
            SR.SFX && SR.SFX.hit && SR.SFX.hit();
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
                signature: !!opts.signature, hitSet: opts.hitSet || [], returned: false,
                originX: x, originY: y,
            });
        }

        spawnEnemyProjectile(x, y, tx, ty, speed, damage, color, homing) {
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

        updateEnemies(dt) {
            const p = this.player;
            for (const e of this.enemies) {
                if (e.hp <= 0) continue;
                e.hitFlash = Math.max(0, e.hitFlash - dt);
                const def = C.enemies[e.type];
                const angleToPlayer = Math.atan2(p.y - e.y, p.x - e.x);
                const d = dist(e, p);
                const keep = e.type === 'archer' ? (def.keepDistance || 145) : 0;
                e.moving = d > keep + e.radius + p.radius;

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
                    vx = Math.cos(angleToPlayer) * e.speed;
                    vy = Math.sin(angleToPlayer) * e.speed;
                    if (e.type === 'charger') {
                        e.attackTimer -= dt;
                        if (e.attackTimer <= 0 && d < 320) {
                            e.telegraphTimer = def.telegraph;
                            e.attackTimer = def.cooldown;
                        }
                    }
                }
                // 同类轻微分离，避免完全重叠
                for (let j = 0; j < this.enemies.length; ++j) {
                    const o = this.enemies[j];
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
                e.x += vx * dt;
                e.y += vy * dt;
                this.collideObstacles(e, e.radius);
                e.facing = Math.atan2(this.player.y - e.y, this.player.x - e.x); // 始终正对玩家

                // 接触伤害
                if (dist(e, p) <= e.radius + p.radius + 2) {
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

                if (b.friendly) {
                    for (const e of this.allTargets()) {
                        if (b.hitSet.indexOf(e) >= 0) continue;
                        if (Math.hypot(b.x - e.x, b.y - e.y) <= b.radius + e.radius) {
                            b.hitSet.push(e);
                            this.damageEnemy(e, b.damage, b.source, b.element, b.crit);
                            if (b.pierce > 0) { b.pierce--; }
                            else if (!b.boomerang) { b.life = 0; break; }
                        }
                    }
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
                enemy.status.fire = 0;
                enemy.status.ice = 0;
                return;
            }
            if (key === 'overload' || key === 'shock_spread') {
                this.fx.push({ type: 'ring', x: enemy.x, y: enemy.y, r: 95,
                    color: C.elements.colors.lightning, life: 0.35, maxLife: 0.35 });
                for (const other of this.allTargets()) {
                    if (dist(enemy, other) <= 95) {
                        this.damageEnemy(other, SR.normalDamageOf(this.stats) * 0.55,
                            SR.REACTIONS[key].name, null, false, true);
                    }
                }
            } else if (key === 'corrosive_burn') {
                enemy.status.fire = C.elements.duration * 1.5;
                this.damageEnemy(enemy, SR.normalDamageOf(this.stats) * 0.4,
                    SR.REACTIONS[key].name, null, false, true);
            } else if (key === 'brittle') {
                enemy.status.vulnerable = 4;
                this.addFloat(enemy.x, enemy.y - 30, '脆化 +20%', '#b57cff');
            }
        }

        damageEnemy(enemy, amount, source, element, crit, silent) {
            if (!enemy || enemy.hp <= 0) return;
            if (enemy.isBoss) {
                this.applyDamageToBoss(amount, source, element, crit, silent);
                return;
            }
            let dmg = amount;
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
            this.fx.push({ type: 'ring', x: enemy.x, y: enemy.y, r: enemy.radius * 2.4,
                color: enemy.color, life: 0.25, maxLife: 0.25 });
            const orbXp = Math.round(enemy.xp);
            if (this.stats.magnet > 0) {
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
            const magnet = magnetActive ? (this.magnetRadius || C.stats.magnetBaseRadius) : C.player.pickupRadius;
            for (const orb of this.pickups) {
                const d = dist(orb, p);
                if (d < magnet) {
                    const a = Math.atan2(p.y - orb.y, p.x - orb.x);
                    const pull = magnetActive ? 720 + (magnet - d) * 2.5 : 160 + (magnet - d) * 1.8;
                    orb.x += Math.cos(a) * pull * dt;
                    orb.y += Math.sin(a) * pull * dt;
                }
                if (d <= p.radius + orb.radius + 4) {
                    orb.taken = true;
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
                this.clampToRoom(orb, orb.radius);
                if (dist(orb, goal) < goal.radius) {
                    goal.reached = true;
                    this.addFloat(goal.x, goal.y - 26, '光球入阵！', '#ffd54f');
                }
            }
        }

        openRelic(chest) {
            const relic = this.rng.pick(C.bonuses.relics);
            this.relics.push(relic);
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
                if (relic.stat === 'cdr') this.stats.cdr = Math.min(C.stats.cdrCap, this.stats.cdr);
            }
            this.setBanner('遗物获得：' + relic.icon + ' ' + relic.name + '（' + relic.desc + '）', 2.4);
            SR.SFX && SR.SFX.levelup && SR.SFX.levelup();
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
            this.player.xp += amount;
            while (this.player.xp >= this.player.nextXp && this.player.level < 99) {
                this.player.xp -= this.player.nextXp;
                this.player.level++;
                this.player.nextXp = SR.xpForLevel(this.player.level);
                this.increaseMaxHpOnLevel();
                this.spellLevel++;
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
            return true;
        }

        openUpgradeChoices(context) {
            this.upgradeContext = context || 'level';
            this.upgradeChoices = SR.drawStatCards(this.rng, this.stats, this.stats.luck,
                C.cards.choicesPerLevel);
            this.phase = 'upgrade';
            this.emit();
        }

        chooseUpgrade(index) {
            if (this.phase !== 'upgrade' || !this.upgradeChoices[index]) return;
            const card = this.upgradeChoices[index];
            this.stats[card.statKey] = card.after;
            if (card.statKey === 'critRate') this.stats.critRate = Math.min(C.stats.critRateCap, this.stats.critRate);
            if (card.statKey === 'cdr') this.stats.cdr = Math.min(C.stats.cdrCap, this.stats.cdr);
            if (card.statKey === 'lifesteal') {
                this.stats.lifesteal = Math.min(C.stats.lifestealCap, this.stats.lifesteal);
            }
            if (card.statKey === 'magnet') {
                this.magnetRadius = Math.round(C.stats.magnetBaseRadius * (1 + card.inc));
                this.setBanner('🧲 磁铁激活 ' + C.stats.magnetDuration + ' 秒 · 吸附半径 ' +
                    this.magnetRadius + 'px', 2.0);
            }
            this.cards.push(card);
            this.addFloat(this.player.x, this.player.y - 36,
                card.statName + ' ' + SR.formatStatDelta(card.statKey, card.delta), card.tier.border);
            this.upgradeChoices = [];
            this.phase = 'playing';
            this.emit();
        }

        refreshUpgrades() {
            if (this.phase !== 'upgrade' || this.refreshLeft <= 0) return;
            this.refreshLeft--;
            this.upgradeChoices = SR.drawStatCards(this.rng, this.stats, this.stats.luck,
                C.cards.choicesPerLevel);
            this.emit();
        }

        openElementChoices() {
            this.elementChoices = Object.keys(SR.ELEMENTS).map(function (id) {
                return Object.assign({ id: id }, SR.ELEMENTS[id]);
            });
            this.phase = 'element';
            this.emit();
        }

        chooseElement(index) {
            if (this.phase !== 'element' || !this.elementChoices[index]) return;
            const el = this.elementChoices[index];
            this.elements.push(el.id);
            this.setBanner('元素铭刻：' + el.icon + ' ' + el.name + '（' + el.status + '）', 2.0);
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
            this.setBanner('元素融合：' + f.icon + ' ' + f.name, 2.2);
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
            this.updatePlayer(dt);
            this.updateMagnet(dt);
            this.updateScrolls(dt);
            this.updateAutoAttack(dt);
            if (this.stage === 'waves' || this.stage === 'waves2') this.updateWaves(dt);
            this.updateEnemies(dt);
            if (this.boss) this.updateBoss(dt);
            this.updateProjectiles(dt);
            this.updatePickups(dt);
            this.updateQuest(dt);
            this.updateProps(dt);
        }

        updateEffects(dt) {
            for (const f of this.floats) {
                f.life -= dt;
                f.y -= 28 * dt;
            }
            this.floats = this.floats.filter(function (f) { return f.life > 0; });
            for (const x of this.fx) x.life -= dt;
            this.fx = this.fx.filter(function (x) { return x.life > 0; });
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
            this.emit();
        }

        addFloat(x, y, text, color) {
            if (this.floats.length > 120) this.floats.shift();
            this.floats.push({ x: x, y: y, text: String(text), color: color || '#ffffff', life: 0.9, maxLife: 0.9 });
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
                bossType: r.bossType || '未抵达',
                bossPhase: r.bossPhase,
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
            };
        }
    }

    function eIsHardShell(affix) { return affix === '硬壳'; }

    SR.Game = Game;
})(window.SR);
