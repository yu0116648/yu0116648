/* 全部数值集中于此；AI 生成内容，见 README.md 声明 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    SR.CONFIG = {
        canvas: {
            viewWidth: 1080,
            viewHeight: 640,
            roomWidth: 2400,            // 大范围矩形石厅（镜头跟随玩家）
            roomHeight: 1600,
            wallThickness: 28,
        },

        player: {
            baseHp: 100,
            hpPerLevel: 0.06,           // 每升 1 级 +6% 基础最大生命
            radius: 14,
            pickupRadius: 40,           // 近身拾取基准距离
            xpAbsorbRadius: 85,         // 默认小范围经验球吸收（温和牵引，远小于磁铁卡全屏吸附）
            invuln: 0.65,
            contactDamageMult: 0.55,
            dashCooldown: 4.0,          // 闪避冷却，配合无敌帧可穿怪走位
            dashDuration: 0.14,
            dashSpeedMult: 2.2,
            attackInterval: 0.72,       // 自动攻击基础间隔（受减少攻击间隔卡影响）
        },

        // 8 项基础属性 + 吸血 / 回血 / 磁铁三项机制属性
        // 常规伤害 = (技能伤害 * 0.75 + 基础伤害 * 50%) * damageScale
        // 暴击伤害 = 常规伤害 * 暴击伤害倍率（默认 1.5）
        stats: {
            baseDamage: 100,
            skillDamage: 50,
            critRate: 0.05,
            critDamage: 1.5,
            moveSpeed: 200,
            luck: 10,
            attackRange: 150,           // 缩小的自动攻击半径，需主动贴近怪物
            attackIntervalMult: 1.0,    // 攻击间隔系数，越小攻击越快（取代原冷却缩减卡）
            attackIntervalMultMin: 0.35,
            attackIntervalCardFactor: 0.5, // 卡面增幅的 50% 用于缩减攻击间隔
            lifesteal: 0,               // 造成伤害时按比例吸血
            regen: 0,                   // 每秒按最大生命比例回血，上限 75% 最大生命
            magnet: 0,                  // 磁铁剩余生效秒数（属性卡激活，默认 0）
            magnetDuration: 15,         // 磁铁卡单次有效时间 15 秒
            magnetMaxDuration: 60,      // 连续选取时的累计上限
            magnetBaseRadius: 460,      // 磁铁生效时的基础吸附半径（再乘卡面增幅）
            normalSkillFactor: 0.75,
            normalBaseFactor: 0.5,
            damageScale: 0.35,          // 伤害系数：初始常规伤害 ≈ 31，暴击 ≈ 46
            critRateCap: 0.95,
            lifestealCap: 0.20,         // 吸血属性比例上限（吸血比例封顶 20%）
            lifestealSingleCap: 0.05,   // 单次吸血 ≤ 5% 最大生命
            lifestealCardBudget: 0.20,  // 累计回血额度 ≤ 20% 最大生命（与吸血属性比例上限不同维度）
            regenCapRatio: 0.75,        // 回血上限 75% 最大生命
        },

        statMeta: {
            baseDamage: { name: '基础伤害', format: 'int', cardBase: 100, desc: '常规伤害的主要来源（×50%）' },
            skillDamage: { name: '技能伤害', format: 'int', cardBase: 50, desc: '法术 / 武器加伤（×0.75）' },
            critRate: { name: '暴击率', format: 'percent', cardBase: 0.10, desc: '触发暴击的概率' },
            critDamage: { name: '暴击伤害', format: 'mult', cardBase: 1.5, desc: '暴击时的伤害倍率' },
            moveSpeed: { name: '移速', format: 'int', cardBase: 200, desc: '角色移动速度（px/s）' },
            luck: { name: '幸运', format: 'int', cardBase: 10, desc: '提高抽取高品质卡牌概率' },
            attackRange: { name: '攻击范围', format: 'int', cardBase: 150, desc: '自动攻击可命中的距离' },
            attackIntervalMult: { name: '减少攻击间隔', format: 'interval', cardBase: 1.0,
                desc: '降低攻击间隔系数（下限 35%），出手更快，取代冷却缩减' },
            lifesteal: { name: '吸血', format: 'percent', cardBase: 0.06, desc: '击伤怪物回血，单次 ≤5%、全局累计 ≤20% 最大生命' },
            regen: { name: '回血', format: 'percent', cardBase: 0.02, desc: '每秒按最大生命比例回复，最多回至 75% 生命' },
            magnet: { name: '磁铁', format: 'duration', cardBase: 15, desc: '激活 15 秒经验球吸附，卡面增幅扩大吸附范围' },
        },

        // 卡牌：只看属性值增幅 10%~50%，对应白 / 蓝 / 紫 / 红四档
        cards: {
            choicesPerLevel: 3,
            statKeys: ['baseDamage', 'skillDamage', 'critRate', 'critDamage', 'moveSpeed', 'luck',
                'attackRange', 'attackIntervalMult', 'lifesteal', 'regen', 'magnet'],
            attackRangeSkipChance: 0.72, // 大幅降低「攻击范围」卡出现概率
            minIncrease: 0.10,
            maxIncrease: 0.50,
            luckBiasPerPoint: 0.005,
            luckBiasCap: 0.55,
            tiers: [
                { id: 'common', name: '普通', min: 0.10, max: 0.20, color: '#f4f7ff', border: '#c8d3ec', glow: '#dbe4ff' },
                { id: 'elite', name: '精英', min: 0.20, max: 0.30, color: '#5ec8ff', border: '#2a9df4', glow: '#8ad9ff' },
                { id: 'epic', name: '史诗', min: 0.30, max: 0.40, color: '#b57cff', border: '#8d4de8', glow: '#d8b4ff' },
                { id: 'legendary', name: '传说', min: 0.40, max: 0.50, color: '#ff5d73', border: '#f2325b', glow: '#ffadc0' },
            ],
        },

        // 升级所需经验随等级明显增长，避免开局几秒就连续弹卡
        xp: { base: 70, linear: 32, quadratic: 7 },

        // 怪物始终追击玩家，总血量 / 移速 / 伤害随时间增长
        scaling: {
            hpPerMinute: 0.12,
            speedPerMinute: 0.045,
            damagePerMinute: 0.05,
            speedCap: 1.8,
            damageCap: 2.2,
        },

        spawn: {
            rangedRatio: 0.06,         // 远程怪比例进一步降低
            baseRate: 0.75,            // 开局怪物数量减少
            ratePerMinute: 0.18,
            maxRate: 3.2,
            surgeMultiplier: 1.45,
            surgeMinDuration: 10,
            surgeMaxDuration: 16,
            surgeMinInterval: 40,
            surgeMaxInterval: 64,
            maxOnScreen: 140,
            minPlayerDistance: 420,    // 刷怪点远离角色，避免突然贴脸承伤
            waveSpawnRate: 1.7,        // 每波怪潮刷怪速率
            waveDurationCap: 15,       // 单波最长时长，避免残怪拖住流程
        },

        enemies: {
            slime: {
                name: '果冻史莱姆', hp: 52, speed: 96, damage: 5, xp: 12,
                attackInterval: 1.1, radius: 13, color: '#7ad7ff',
            },
            archer: {
                name: '弓手哥布林', hp: 46, speed: 64, damage: 4, xp: 14,
                attackInterval: 2.5, projectileSpeed: 175, radius: 12,
                keepDistance: 145, color: '#a2e07a',
            },
            charger: {
                name: '尖角冲锋兽', hp: 72, speed: 108, damage: 7, xp: 18,
                telegraph: 0.85, cooldown: 3.6, chargeSpeed: 275, radius: 14,
                color: '#ff9f7a',
            },
            mini: {
                name: '小史莱姆', hp: 22, speed: 118, damage: 3, xp: 5,
                attackInterval: 1.1, radius: 9, color: '#a9e8ff',
            },
            elite: { hpMult: 2.4, damageMult: 1.4, radiusMult: 1.32, xpMult: 3,
                swiftSpeedMult: 1.4, auraRadius: 180, auraSpeedMult: 1.2 },
            timeUnlock: { archer: 60, charger: 110 },
            affixes: ['迅捷', '硬壳', '分裂', '光环'],
        },

        // 元素只在 3 级与 10 级选择，共两次；不与卡牌绑定（图标由 types.js 注入自绘 SVG）
        elements: {
            choiceLevels: [3, 10],
            duration: 3.2,
            reactionCD: 0.5,
            comboWindow: 3.5,           // 3.5 秒无新反应则连击归零
            comboFlash: 0.25,           // 连击屏幕边缘高光时长
            burnDps: 6,
            chillSlow: 0.3,
            acidDefPerStack: 0.1,
            acidMaxStacks: 3,
            colors: { fire: '#ff7a59', ice: '#5cc8ff', lightning: '#ffd54f', acid: '#9bd65f' },
            descriptions: {
                fire: { name: '火焰', status: '灼烧', desc: '命中附加灼烧，持续造成伤害' },
                ice: { name: '冰霜', status: '减速', desc: '命中附加减速，拖住怪潮' },
                lightning: { name: '雷电', status: '感电', desc: '命中附带感电，可触发连锁' },
                acid: { name: '酸液', status: '腐蚀', desc: '命中叠加腐蚀，降低敌人减伤' },
            },
        },

        // 6 / 12 级元素融合（最多 2 次；图标由 types.js 注入自绘 SVG）
        fusion: {
            levels: [6, 12],
            maxFusions: 2,
            options: [
                { id: 'overload', name: '火雷·过载', pair: ['fire', 'lightning'], color: '#ff7a59', desc: '火/雷命中触发范围爆炸，伤害 +25%' },
                { id: 'shock_spread', name: '冰雷·感电扩散', pair: ['ice', 'lightning'], color: '#5cc8ff', desc: '冰/雷命中连锁弹射 +1，伤害 +20%' },
                { id: 'corrosive_burn', name: '酸火·腐蚀燃烧', pair: ['acid', 'fire'], color: '#ff9f43', desc: '酸/火灼烧伤害 +60%，伤害 +20%' },
                { id: 'brittle', name: '酸冰·脆化', pair: ['acid', 'ice'], color: '#b57cff', desc: '酸/冰命中附加 20% 易伤，伤害 +20%' },
            ],
        },

        // 专属技能 / 武器（每级升级 +1 技能等级；20 级解锁单法术契约）
        weapons: {
            astral_orb: {
                name: '星体法球', type: 'ranged', category: 'ranged', icon: '✦', color: '#a78bfa',
                desc: '从敌人头顶召唤星体砸落，随等级增加星体数与爆炸威力',
            },
            arcane_greatsword: {
                name: '奥术阔剑', type: 'melee', category: 'melee', icon: '⚔', color: '#b8dcff',
                desc: '旋转大剑横扫，每 3 次抖剑增伤 60%',
            },
            sun_pulse: {
                name: '太阳脉冲', type: 'ranged', category: 'ranged', icon: '☀', color: '#ffbe4f',
                desc: '近身环形光爆，范围短、瞬间爆发高',
            },
            crescent_boomerang: {
                name: '新月回旋镖', type: 'ranged', category: 'ranged', icon: '☾', color: '#89d6ff',
                desc: '穿透并返回的月刃，往返两次命中',
            },
            arcane_bolt: {
                name: '基础魔弹', type: 'ranged', category: 'ranged', icon: '✧', color: '#7bdff2',
                desc: '通用法术：自动瞄准最近敌人发射魔弹',
            },
            iron_slash: {
                name: '铁制长剑', type: 'melee', category: 'melee', icon: '🗡', color: '#e6ecf8',
                desc: '通用近战武器：前方扇形挥砍',
            },
            // 每名角色的专属副形态：三类攻击方式齐全（远程 / 近战 / 法术范围）
            star_blade: {
                name: '星辉杖斩', type: 'melee', category: 'melee', icon: '✦', color: '#b57cff',
                desc: '星辉法杖横扫，近身范围高于长剑', radiusFactor: 0.80, damageMult: 1.05,
            },
            star_nova: {
                name: '星轨新星', type: 'spell', category: 'spell', icon: '✹', color: '#b57cff',
                desc: '在目标处引爆星轨法阵，延迟追加二段星爆', spellRadius: 165, damageMult: 1.10,
                doubleBlast: true,
            },
            sword_wave: {
                name: '剑气斩波', type: 'ranged', category: 'ranged', icon: '≫', color: '#b8dcff',
                desc: '挥出直线穿透剑气，贯穿整列怪物', projectileSpeed: 440, pierce: 4,
                damageMult: 1.0,
            },
            earth_shock: {
                name: '裂地重击', type: 'spell', category: 'spell', icon: '◈', color: '#ff9f7a',
                desc: '以目标为中心震裂地面并向外扩散冲击波', spellRadius: 150, damageMult: 1.15,
                shockwave: true,
            },
            solar_saber: {
                name: '烈阳刃', type: 'melee', category: 'melee', icon: '☀', color: '#ffbe4f',
                desc: '炽热弯刃扇形斩击，无元素时附加火焰', radiusFactor: 0.78, damageMult: 1.05,
                bonusElement: 'fire',
            },
            sun_flare: {
                name: '耀斑领域', type: 'spell', category: 'spell', icon: '❂', color: '#ff9f43',
                desc: '大范围耀斑轰击，延迟追加一次二次引爆', spellRadius: 185, damageMult: 1.10,
                doubleBlast: true,
            },
            moon_sickle: {
                name: '银月弯镰', type: 'melee', category: 'melee', icon: '☾', color: '#89d6ff',
                desc: '月牙镰刀回旋斩，无元素时附加冰霜', radiusFactor: 0.78, damageMult: 1.0,
                bonusElement: 'ice',
            },
            lunar_tide: {
                name: '月潮结界', type: 'spell', category: 'spell', icon: '◉', color: '#89d6ff',
                desc: '展开月潮法阵造成范围伤害并减速敌人', spellRadius: 180, damageMult: 1.05,
                slowArea: true,
            },
        },

        // F 键循环的三类攻击方式与每名角色的专属武器组（顺序：远程 → 近战 → 法术范围）
        attackFormOrder: ['ranged', 'melee', 'spell'],
        attackForms: {
            ranged: { id: 'ranged', name: '远程攻击', icon: '✧', color: '#7bdff2',
                desc: '弹幕 / 追踪 / 穿透，中远距离持续输出' },
            melee: { id: 'melee', name: '近战攻击', icon: '⚔', color: '#ff8fab',
                desc: '贴身扇形挥砍，可关自动攻击改手动定向' },
            spell: { id: 'spell', name: '法术范围', icon: '✹', color: '#b57cff',
                desc: '在目标处展开大范围法术轰击，清群与联动地形' },
        },
        characterKits: {
            reginald: { ranged: 'astral_orb', melee: 'star_blade', spell: 'star_nova' },
            ludwig: { melee: 'arcane_greatsword', ranged: 'sword_wave', spell: 'earth_shock' },
            sun_mage: { ranged: 'sun_pulse', melee: 'solar_saber', spell: 'sun_flare' },
            moon_mage: { ranged: 'crescent_boomerang', melee: 'moon_sickle', spell: 'lunar_tide' },
        },

        contract: {
            spellLevel: 20,
            damageMult: 1.8,
            cooldownMult: 0.7,
            name: '单法术契约',
        },

        // 三关卡三首领：计时只累计非首领战的用户游戏时间（秒）
        progression: {
            stages: 3,
            bossTimes: [180, 480, 840],          // 3 / 8 / 14 分钟触发首领
            stageDifficulty: [1.0, 1.35, 1.8],   // 关卡怪物属性成长倍率
            endlessBossInterval: 480,            // 无尽模式每隔 8 分钟非首领战时间再刷首领
            waveTargetGrowth: 1.2,
            waveTargetCap: 18,
            astralCountBonus: 2,                 // 星体法师「星群增殖」额外星体数
            astralBlastMult: 1.45,               // 星体法师「星陨爆裂」爆炸半径倍率
            astralBlastDamageMult: 1.15,
            moonFrostPierceBonus: 2,
            sunChainDelay: 0.28,
            sunChainRadiusMult: 1.35,
            sunChainDamageMult: 0.7,
            greatswordExtraSwings: 2,
            greatswordExtraDamageMult: 0.65,
        },

        // 角色专属流派卡：同一角色两条分支互斥，选一条后另一条本局不再刷新
        signatureCards: {
            reginald: [
                { id: 'astral_count', name: '星群增殖', icon: '✦',
                    desc: '每次召唤额外 +2 颗星体砸向敌人（星体雨流派）' },
                { id: 'astral_blast', name: '星陨爆裂',
                    desc: '星体落地爆炸范围 +45%（大范围轰炸流派）' },
            ],
            ludwig: [
                { id: 'greatsword_count', name: '双剑旋风', icon: '⚔',
                    desc: '每次挥剑追加 2 段旋转斩击（连斩流派）' },
                { id: 'greatsword_shock', name: '震地重斩', icon: '🗡',
                    desc: '每 3 次抖剑释放震地冲击波并提升伤害（爆发流派）' },
            ],
            sun_mage: [
                { id: 'sun_field', name: '日冕灼场', icon: '☀',
                    desc: '太阳脉冲留下 4 秒灼烧地面（持续灼烧流派）' },
                { id: 'sun_chain', name: '耀斑连爆',
                    desc: '太阳脉冲追加一次更大范围的二次引爆（连爆流派）' },
            ],
            moon_mage: [
                { id: 'moon_count', name: '双月回旋', icon: '☾',
                    desc: '新月回旋镖额外 +1 枚且穿透 +1（月刃清杂流派）' },
                { id: 'moon_frost', name: '月蚀领域',
                    desc: '月刃附加减速与腐蚀、穿透 +2（控场流派）' },
            ],
        },

        characters: [
            {
                id: 'reginald', name: '雷金纳德', title: '星体法师', icon: '✦',
                attackType: 'ranged', weaponId: 'astral_orb',
                hpMult: 1, armor: 0, damageReduction: 0, sunDamage: 0, moonDamage: 0,
                talentStats: { luck: 25 },
                color: '#9c88ff', hair: '#7b68ee', outfit: '#5b4bc4',
                desc: '召唤星体从敌人头顶砸落，天赋 +幸运，新手友好。',
                talent: '+幸运值 · 专属星体法球（头顶召唤星体砸落）',
            },
            {
                id: 'ludwig', name: '路德维希', title: '大宝剑', icon: '⚔',
                attackType: 'melee', weaponId: 'arcane_greatsword',
                hpMult: 1.2, armor: 10, damageReduction: 0, sunDamage: 0, moonDamage: 0,
                talentStats: { moveSpeed: -32 },
                color: '#6fb8ff', hair: '#dce7ff', outfit: '#3d6cb5',
                desc: '旋转奥术阔剑近战爆发，天赋 +护甲 -移速。',
                talent: '+护甲 -移速 · 专属奥术阔剑（旋转大剑、抖剑增伤）',
            },
            {
                id: 'sun_mage', name: '太阳法师', title: '烈日咏者', icon: '☀',
                attackType: 'ranged', weaponId: 'sun_pulse',
                hpMult: 0.8, armor: 0, damageReduction: 0, sunDamage: 0.25, moonDamage: 0,
                talentStats: {},
                color: '#ffb84f', hair: '#ff9f43', outfit: '#e86a33',
                desc: '太阳脉冲短距高爆，手短易暴毙，适合贴身拉扯。',
                talent: '+太阳伤害 · 专属太阳脉冲（短距爆发）',
            },
            {
                id: 'moon_mage', name: '月亮法师', title: '银月守望', icon: '☾',
                attackType: 'ranged', weaponId: 'crescent_boomerang',
                hpMult: 0.95, armor: 0, damageReduction: 0.12, sunDamage: 0, moonDamage: 0.18,
                talentStats: {},
                color: '#89d6ff', hair: '#b8dcff', outfit: '#5a82c4',
                desc: '新月回旋镖穿透并返回，兼顾控场与清杂，天赋 +月伤 / 减伤。',
                talent: '+月伤 / 减伤 · 专属新月回旋镖（穿透 + 返回）',
            },
        ],

        // 局内增益：遗物、卷轴、小游戏
        bonuses: {
            chestRespawn: 32,       // 宝箱拾取后消失，冷却 32 秒重新刷新
            cursedChestChance: 0.25, // 25% 概率刷新诅咒宝箱
            curseWaveCount: 2,      // 诅咒持续 2 波怪潮
            curseWaveMult: 1.3,     // 诅咒期间刷怪目标数 ×1.3
            cursedRelicPool: ['greed_ring', 'life_crystal', 'sun_emblem', 'hourglass'],
            relics: [
                { id: 'star_charm', name: '星辉护符', icon: '★', desc: '暴击率 +10%', stat: 'critRate', add: 0.10 },
                { id: 'wind_boots', name: '疾风短靴', icon: '✧', desc: '移速 +12%', stat: 'moveSpeed', mult: 1.12 },
                { id: 'greed_ring', name: '贪婪指环', icon: '◈', desc: '幸运 +18', stat: 'luck', add: 18 },
                { id: 'life_crystal', name: '生命结晶', icon: '♥', desc: '最大生命 +25 并回复', hpAdd: 25 },
                { id: 'hourglass', name: '疾速沙漏', icon: '⌛', desc: '攻击间隔 -10%', stat: 'attackIntervalMult', mult: 0.90 },
                { id: 'sun_emblem', name: '日轮徽章', icon: '☀', desc: '基础伤害 +15%', stat: 'baseDamage', mult: 1.15 },
                // 以下 8 件为规则型遗物：由 effect 字段在 engine.js openRelic 分发，不借用 stat 字段污染属性卡面板
                { id: 'prism_lens', name: '弹射棱镜', icon: '◇', effect: 'prism_lens',
                    desc: '弹幕命中后弹向 120px 内另一敌人 1 次' },
                { id: 'ember_core', name: '余烬核心', icon: '✹', effect: 'ember_core',
                    desc: '击杀敌人原地留 1 秒火格，附带灼烧' },
                { id: 'dash_echo', name: '闪避残影', icon: '✧', effect: 'dash_echo',
                    desc: '闪避路径留下 3 枚星屑，0.4 秒后爆炸' },
                { id: 'blood_pact', name: '血契', icon: '♥', effect: 'blood_pact',
                    desc: '最大生命 -20%，吸血比例 +8%（仍受 20% 比例与累计额度双上限约束）' },
                { id: 'combo_resonance', name: '连击共鸣', icon: '♪', effect: 'combo_resonance',
                    desc: '反应连击每 +1 全伤害 +3%，上限 +30%' },
                { id: 'curse_ward', name: '诅咒免疫', icon: '◈', effect: 'curse_ward',
                    desc: '诅咒宝箱怪潮加成 +30%→+10%，开箱额外给 2 件遗物二选一' },
                { id: 'xp_convert', name: '拾取转化', icon: '✦', effect: 'xp_convert',
                    desc: '每拾取 10 个经验球，下一次攻击必暴击' },
                { id: 'low_hp_fury', name: '残血狂暴', icon: '⚡', effect: 'low_hp_fury',
                    desc: 'HP < 35% 时攻速 +35%、受击伤害 +20%' },
            ],
            scrolls: [
                { id: 'fury', name: '狂怒卷轴', icon: '📜', desc: '25 秒内伤害 +35%', duration: 25, damageMult: 1.35 },
                { id: 'haste', name: '疾行卷轴', icon: '📜', desc: '25 秒内移速 +25%、攻速 +25%', duration: 25, speedMult: 1.25, cooldownMult: 0.75 },
                { id: 'barrier', name: '守护卷轴', icon: '📜', desc: '25 秒内减伤 30%', duration: 25, drAdd: 0.30 },
            ],
        },

        // 关间「星轨赌约」：击败第 1、2 关 Boss 后从 4 条中按主 rng 抽 2 条二选一
        stagePacts: [
            { id: 'greedy_orbit', name: '贪婪星轨', icon: '◉',
                desc: '怪潮目标数 +20%，经验与掉落 +30%',
                benefit: '怪潮目标 +20% · 经验与掉落 +30%', cost: '敌人更密集' },
            { id: 'fragile_ward', name: '脆弱之盾', icon: '◇',
                desc: '最大生命 -15%，闪避 CD -1.2 秒',
                benefit: '闪避冷却 -1.2s', cost: '最大生命 -15%' },
            { id: 'overload_element', name: '超载元素', icon: '✹',
                desc: '反应伤害 +50%，连击窗口 -1 秒',
                benefit: '反应伤害 +50%', cost: '连击窗口 -1s' },
            { id: 'minimalism', name: '极简主义', icon: '▣',
                desc: '属性卡只出白/蓝，但每次升级多 1 张可选',
                benefit: '每次升级 4 张可选', cost: '属性卡仅白 / 蓝品质' },
        ],

        // 开局全局变异规则：标准模式为 null，每日种子强制标准模式
        mutations: [
            { id: 'flame_age', name: '烈焰时代', icon: '♨',
                desc: '火焰与灼烧伤害 +60%，但玩家每秒受 1 点灼烧' },
            { id: 'swarm_surge', name: '怪潮涌动', icon: '✹',
                desc: '刷怪速率 +35%，经验获取 +35%' },
            { id: 'bullet_hell', name: '弹幕地狱', icon: '✧',
                desc: '敌方弹速 +25%，玩家闪避 CD -1.5 秒' },
            { id: 'element_boon', name: '元素丰饶', icon: '✦',
                desc: '3 级直接给 2 个元素，但 Boss 血量 +25%' },
        ],

        // 任务取代随机事件，完成后额外一次卡牌选择
        quests: [
            { id: 'kill', name: '清剿任务', goal: '击败 16 只怪物', type: 'kill', target: 16 },
            { id: 'survive', name: '守卫任务', goal: '在任务区域存活 22 秒', type: 'survive', duration: 22 },
            { id: 'braziers', name: '点火任务', goal: '点亮房间内 2 座火盆', type: 'brazier', target: 2 },
            { id: 'orb', name: '光球任务', goal: '把光球推入金色法阵', type: 'orb', target: 1 },
        ],

        boss: {
            baseHpScale: 0.65,
            telegraphTime: 0.65,        // Boss 招式统一预警时长（预警期不释放该招式）
            enrageTime: 99,             // 首领狂暴秒数（首领战计时，保持当前实际手感）
            phase2Time: 80,
            phase2HpRatio: 0.5,
            enrageAttackSpeedMult: 1.35,
            reinforceMin: 14,
            reinforceMax: 18,
            zoneDamage: 3,              // 站在首领领域内每秒承伤
            zoneDamageInterval: 1.0,
            // 8 种攻击方式，首领随机施展其中 4 种
            patterns: ['ring', 'spiral', 'homing', 'charge', 'summon', 'shockwave', 'beam', 'shield'],
            // 内部 10 个首领，同一局随机抽取且已出现过的不重复
            roster: [
                { id: 'cyclops_shaman', name: '独眼萨满·摩洛克', visual: 'cyclops', hp: 1150, shield: 0, dr: 0.05,
                    speed: 74, radius: 30, attackInterval: 1.9, damage: 10, color: '#9c88ff',
                    mechanic: '骷髅法杖召唤环弹与追踪弹，随机展开灼烧结界',
                    attacks: ['ring', 'homing', 'summon', 'shockwave'] },
                { id: 'shield_guard', name: '裂盾守卫·阿克琉', visual: 'shield', hp: 1400, shield: 520, dr: 0.10,
                    shieldDR: 0.7, brokenVulnerable: 0.45, brokenDuration: 5, shieldRegen: 16,
                    speed: 70, radius: 34, attackInterval: 1.8, damage: 11, color: '#5cc8ff',
                    mechanic: '护盾减伤 70%，持盾冲撞并释放环形冲击波',
                    attacks: ['ring', 'charge', 'shield', 'shockwave'] },
                { id: 'iron_lich', name: '铁壁巫妖·维萨', visual: 'lich', hp: 1500, shield: 0, dr: 0.35,
                    speed: 76, radius: 32, attackInterval: 1.6, damage: 11, color: '#9bd65f',
                    mechanic: '常驻减伤 35%，螺旋弹幕与扫射死亡光线',
                    attacks: ['spiral', 'beam', 'summon', 'homing'] },
                { id: 'star_core', name: '星陨法核·塞拉', visual: 'core', hp: 1280, shield: 0, dr: 0,
                    speed: 88, radius: 30, attackInterval: 2.2, damage: 10, color: '#ff7a59',
                    mechanic: '旋转星屑螺旋弹幕 + 追踪星弹，走位穿过缺口',
                    attacks: ['spiral', 'homing', 'ring', 'beam'] },
                { id: 'horn_breaker', name: '裂角狂兽·格罗', visual: 'horned', hp: 1320, shield: 0, dr: 0.08,
                    speed: 92, radius: 32, attackInterval: 1.7, damage: 13, color: '#ff9f7a',
                    mechanic: '高速蓄力冲撞，落地掀起扩散震波',
                    attacks: ['charge', 'shockwave', 'ring', 'summon'] },
                { id: 'goblin_king', name: '哥布林王·吱吱', visual: 'goblin', hp: 1180, shield: 0, dr: 0,
                    speed: 90, radius: 29, attackInterval: 1.5, damage: 9, color: '#a2e07a',
                    mechanic: '持续召唤哥布林援军并乱射弯弓箭雨',
                    attacks: ['summon', 'homing', 'ring', 'beam'] },
                { id: 'frost_oracle', name: '霜语先知·莉娜', visual: 'lich', hp: 1220, shield: 180, dr: 0.12,
                    shieldRegen: 12, speed: 72, radius: 30, attackInterval: 1.8, damage: 10, color: '#6dd8ff',
                    mechanic: '冰晶螺旋与寒霜扫射，周期性加固护盾',
                    attacks: ['spiral', 'shockwave', 'beam', 'shield'] },
                { id: 'flame_jester', name: '焰影小丑·派PI', visual: 'cyclops', hp: 1200, shield: 0, dr: 0,
                    speed: 96, radius: 28, attackInterval: 1.4, damage: 9, color: '#ff5d73',
                    mechanic: '高频率环形与螺旋火弹，穿插突进冲撞',
                    attacks: ['ring', 'spiral', 'charge', 'homing'] },
                { id: 'void_weaver', name: '虚空织者·诺尔', visual: 'core', hp: 1350, shield: 0, dr: 0.10,
                    speed: 78, radius: 31, attackInterval: 1.7, damage: 11, color: '#b57cff',
                    mechanic: '虚空射线 + 追踪裂隙弹，召唤虚空生物',
                    attacks: ['beam', 'homing', 'summon', 'spiral'] },
                { id: 'titan_warden', name: '星穹巨像·泰坦', visual: 'shield', hp: 1650, shield: 380, dr: 0.20,
                    shieldDR: 0.5, brokenVulnerable: 0.4, brokenDuration: 5, shieldRegen: 14,
                    speed: 62, radius: 36, attackInterval: 2.0, damage: 14, color: '#ffd54f',
                    mechanic: '重甲护盾 + 大范围震波与碾压冲撞',
                    attacks: ['shockwave', 'charge', 'ring', 'shield'] },
            ],
        },

        dungeon: {
            roomsPerMap: 2,         // 进入下一关时房间进度计数上限（限制 roomInFloor 显示值，不控制实际房数）
            mapOrder: ['hall', 'corridor', 'forge', 'frost', 'sanctum'],
            themes: {
                hall: {
                    id: 'hall', name: '晴空石厅', desc: '开阔明亮 · 中央双岩 · 稀疏石阵',
                    feature: '标准怪潮 · 门槛最低', difficulty: 1.00,
                    pillarScale: 0.95, peripheralRocks: 10, waveMult: 1.0,
                    bossHpMult: 1.0, bossDamageMult: 1.0, rangedBias: 0, chargerBias: 0,
                    accent: '#7bdff2', floorTop: '#f4f0ff', floorBottom: '#dce6fb',
                },
                corridor: {
                    id: 'corridor', name: '月影回廊', desc: '密集石柱 · 窄道迂回 · 适合穿透',
                    feature: '怪潮 +10% · 石柱更密', difficulty: 1.20,
                    pillarScale: 1.18, peripheralRocks: 14, waveMult: 1.10,
                    bossHpMult: 1.12, bossDamageMult: 1.08, rangedBias: 0.02, chargerBias: 0,
                    accent: '#b57cff', floorTop: '#eee7ff', floorBottom: '#d8d4f7',
                },
                forge: {
                    id: 'forge', name: '熔岩熔炉', desc: '熔岩裂谷 · 对称石壁 · 高温压迫',
                    feature: '冲锋怪增多 · 怪潮 +20%', difficulty: 1.45,
                    pillarScale: 1.08, peripheralRocks: 12, waveMult: 1.20,
                    bossHpMult: 1.25, bossDamageMult: 1.16, rangedBias: 0, chargerBias: 0.14,
                    accent: '#ff9a62', floorTop: '#fff0e8', floorBottom: '#ffd8c2',
                },
                frost: {
                    id: 'frost', name: '霜晶庭园', desc: '冰晶丛生 · 多柱散落 · 缓步压迫',
                    feature: '远程稍多但移速低 · 怪潮 +30%', difficulty: 1.70,
                    pillarScale: 1.12, peripheralRocks: 15, waveMult: 1.30,
                    bossHpMult: 1.38, bossDamageMult: 1.24, rangedBias: 0.04, chargerBias: 0.04,
                    accent: '#6dd8ff', floorTop: '#eefaff', floorBottom: '#cfe9fb',
                },
                sanctum: {
                    id: 'sanctum', name: '星陨圣殿', desc: '四石拱卫 · 星轨结界 · 最终试炼',
                    feature: '全怪种 · 怪潮 +45% · 大 Boss 强化', difficulty: 2.00,
                    pillarScale: 1.22, peripheralRocks: 16, waveMult: 1.45,
                    bossHpMult: 1.55, bossDamageMult: 1.32, rangedBias: 0.05, chargerBias: 0.10,
                    accent: '#ffd54f', floorTop: '#f9f2ff', floorBottom: '#e4d6fb',
                },
            },
            // 中央石阵模板（每套至少 2 块独立岩石），外围另有 10~14 块散布岩石
            templates: [
                { name: '中央双岩', rects: [[0.41, 0.36, 0.06, 0.09], [0.53, 0.50, 0.06, 0.09]] },
                { name: '三石鼎立', rects: [[0.38, 0.34, 0.06, 0.08], [0.56, 0.34, 0.06, 0.08], [0.47, 0.54, 0.06, 0.09]] },
                { name: '中轴岩壁', rects: [[0.47, 0.28, 0.05, 0.15], [0.47, 0.56, 0.05, 0.15]] },
                { name: '石门双柱', rects: [[0.40, 0.38, 0.05, 0.17], [0.55, 0.38, 0.05, 0.17]] },
                { name: '错落石群', rects: [[0.35, 0.36, 0.05, 0.08], [0.59, 0.37, 0.05, 0.08], [0.47, 0.56, 0.06, 0.08]] },
                { name: '四石拱卫', rects: [[0.38, 0.32, 0.05, 0.08], [0.56, 0.32, 0.05, 0.08], [0.38, 0.60, 0.05, 0.08], [0.56, 0.60, 0.05, 0.08]] },
                { name: '斜列碎石', rects: [[0.35, 0.32, 0.05, 0.07], [0.47, 0.46, 0.05, 0.07], [0.59, 0.60, 0.05, 0.07]] },
                { name: '双柱错岩', rects: [[0.46, 0.40, 0.06, 0.13], [0.55, 0.56, 0.05, 0.09]] },
            ],
        },

        // 地形元素与地形机制：河道 / 熔岩河 / 冰河 / 泥沼 / 风道 / 星辉祭坛 / 毒沼
        terrain: {
            types: {
                river: { name: '清溪河道', icon: '≈', color: '#52bfff', edge: '#2d8fd8',
                    speedMult: 0.86, flow: 70, conductive: true },
                lava_river: { name: '熔岩河道', icon: '♨', color: '#ff7a45', edge: '#d94b2b',
                    speedMult: 0.90, flow: 55, dps: 5, hot: true },
                ice_river: { name: '霜晶冰河', icon: '❄', color: '#8be4ff', edge: '#4eb9e8',
                    speedMult: 1.16, flow: 65, slide: true, chill: true },
                wind: { name: '顺风风道', icon: '≫', color: '#d9f3ff', edge: '#8ec6e8',
                    speedMult: 1.18, flow: 95 },
                bog: { name: '泥沼浅滩', icon: '◌', color: '#a6cf7a', edge: '#6fa34f',
                    speedMult: 0.62 },
                ice: { name: '冰晶滑面', icon: '✧', color: '#b8efff', edge: '#6cc7ee',
                    speedMult: 1.15, slide: true, chill: true },
                altar: { name: '星辉祭坛', icon: '✦', color: '#ffd54f', edge: '#e0a52e',
                    speedMult: 1.0, attackIntervalMult: 0.86, damageReduction: 0.10 },
                toxic: { name: '腐蚀毒沼', icon: '◈', color: '#b57cff', edge: '#7e4ad4',
                    speedMult: 0.76, dps: 3, acid: true },
            },
            // 每张地图一条主河道 / 裂谷，再配两类特色区域
            themes: {
                hall: { river: 'river', extras: ['wind', 'altar'], desc: '≈ 清溪河道顺流 · ≫ 风道加速 · ✦ 星辉祭坛' },
                corridor: { river: 'river', extras: ['ice', 'altar'], desc: '≈ 暗渠水流 · ✧ 月光冰面滑行 · ✦ 星辉祭坛' },
                forge: { river: 'lava_river', extras: ['wind', 'altar'], desc: '♨ 熔岩河道灼烧双方 · ≫ 热风风道 · ✦ 星辉祭坛' },
                frost: { river: 'ice_river', extras: ['bog', 'altar'], desc: '❄ 冰河滑行 · ◌ 雪泥浅滩减速 · ✦ 星辉祭坛' },
                sanctum: { river: 'river', extras: ['toxic', 'altar'], desc: '≈ 星辉河道导电 · ◈ 腐蚀毒沼 · ✦ 星辉祭坛' },
            },
            mechanics: {
                riverLightningMult: 1.5,  // 导电河道内雷电伤害 ×1.5 并向附近敌人传导感电
                conductRadius: 110,
                conductDamageMult: 0.45,
                iceSlideDecay: 3.2,       // 冰面滑行惯性衰减系数（越小越滑）
                hazardTickInterval: 0.5,  // 熔岩 / 毒沼伤害结算周期
                riverSpawnPadding: 95,
            },
        },

        endless: {
            difficultyPerCycle: 0.18,
            bossHpPerCycle: 0.25,
            spawnRatePerCycle: 0.1,
            spawnRateCap: 8,
            eliteRatioPerCycle: 0.01,
            eliteRatioCap: 0.15,
        },
    };

    // 房间类型 ID（图鉴 room 分类来源，零数值影响）
    SR.CONFIG.ROOM_TYPES = {
        quest: { id: 'quest', name: '任务法阵房', desc: '完成清剿 / 守卫 / 点火 / 光球任务获取额外抽卡' },
        elite: { id: 'elite', name: '精英领域房', desc: '精英怪携带迅捷 / 硬壳 / 分裂 / 光环词缀' },
        combat: { id: 'combat', name: '纯战斗房', desc: '连续怪潮与宝箱补给' },
    };

    SR.xpForLevel = function (level) {
        const c = SR.CONFIG.xp;
        return Math.round(c.base + c.linear * (level - 1) + c.quadratic * (level - 1) * (level - 1));
    };
})(window.SR);
