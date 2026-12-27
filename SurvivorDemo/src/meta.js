/* 局外记录层：图鉴 / 成就 / 个人最佳 / 统计（仅展示与统计，零数值影响） */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const C = SR.CONFIG;
    const META_KEY = 'sr_starlight_corridor_meta';
    const META_VERSION = 1;

    // 17 个零数值奖励成就：只记录解锁状态，不提供任何属性、掉落或解锁内容
    const ACHIEVEMENTS = [
        { id: 'first_blood', name: '首杀首领', desc: '击败任意一名首领' },
        { id: 'three_bosses', name: '星辉通关', desc: '击败 3 名首领并走出回廊' },
        { id: 'combo_10', name: '元素交响', desc: '单局元素反应连击达到 ×10' },
        { id: 'cursed_chest', name: '与魔鬼交易', desc: '开启一次诅咒宝箱' },
        { id: 'contract', name: '单法术契约', desc: '技能升至 Lv.20 解锁契约' },
        { id: 'all_elements', name: '四元素收藏家', desc: '图鉴集齐全部 4 种元素' },
        { id: 'untouched_3m', name: '纤尘不染', desc: '单局 0 次受击存活 3 分钟' },
        { id: 'endless_5m', name: '无尽旅人', desc: '在无尽模式存活至 5 分钟' },
        { id: 'same_seed_pb', name: '破纪录者', desc: '同种子重开并刷新角色×地图个人最佳' },
        { id: 'five_maps', name: '五图巡礼', desc: '在全部 5 张地图各开局一次' },
        { id: 'codex_boss_half', name: '首领研究者', desc: '图鉴见过至少 5 名首领' },
        { id: 'codex_relic_all', name: '遗物全集', desc: '图鉴集齐全部遗物' },
        { id: 'curse_survivor', name: '诅咒生还者', desc: '开启诅咒宝箱的单局击败首领' },
        { id: 'inspiration', name: '百卡构筑', desc: '单局累计选取 30 张属性卡' },
        { id: 'daily_challenge', name: '每日星辉', desc: '使用每日种子完成一局' },
        { id: 'rule_relic', name: '规则改写者', desc: '首次装备一件带 effect 的规则型遗物' },
        { id: 'three_pacts', name: '星轨赌徒', desc: '单局集齐 3 条星轨赌约' },
    ];

    const CODEX_CATEGORIES = [
        { key: 'boss', name: '首领' },
        { key: 'relic', name: '遗物' },
        { key: 'element', name: '元素' },
        { key: 'fusion', name: '融合' },
        { key: 'enemy', name: '怪物' },
        { key: 'room', name: '房间' },
        { key: 'affix', name: '词缀' },
    ];

    function blankCodex() {
        const out = {};
        for (const c of CODEX_CATEGORIES) out[c.key] = [];
        return out;
    }

    function blankData() {
        return {
            version: META_VERSION,
            codex: blankCodex(),
            achievements: [],
            best: {},
            globalBest: { maxReactionCombo: 0, maxKills: 0, fastestClear: 0 },
            stats: {
                totalRuns: 0, totalKills: 0, totalTime: 0, totalBossKills: 0,
                bossFirstKill: {}, reactions: 0, conflicts: 0, curseChests: 0,
                relicsOpened: 0, mapsPlayed: [],
            },
            daily: {},
        };
    }

    function sanitize(raw) {
        if (!raw || typeof raw !== 'object' || raw.version !== META_VERSION) return null;
        const d = blankData();
        if (raw.codex && typeof raw.codex === 'object') {
            for (const c of CODEX_CATEGORIES) {
                if (Array.isArray(raw.codex[c.key])) {
                    d.codex[c.key] = raw.codex[c.key].filter(function (x) { return typeof x === 'string'; });
                }
            }
        }
        if (Array.isArray(raw.achievements)) {
            const valid = ACHIEVEMENTS.map(function (a) { return a.id; });
            d.achievements = raw.achievements.filter(function (id) { return valid.indexOf(id) >= 0; });
        }
        if (raw.best && typeof raw.best === 'object') {
            for (const ch of Object.keys(raw.best)) {
                if (!raw.best[ch] || typeof raw.best[ch] !== 'object') continue;
                d.best[ch] = {};
                for (const th of Object.keys(raw.best[ch])) {
                    const b = raw.best[ch][th];
                    if (!b || typeof b !== 'object') continue;
                    d.best[ch][th] = {
                        maxTime: Number(b.maxTime) || 0,
                        maxLevel: Number(b.maxLevel) || 0,
                        maxKills: Number(b.maxKills) || 0,
                        maxDps: Number(b.maxDps) || 0,
                        cleared: !!b.cleared,
                        bestSeed: typeof b.bestSeed === 'string' ? b.bestSeed : '',
                    };
                }
            }
        }
        if (raw.globalBest && typeof raw.globalBest === 'object') {
            d.globalBest.maxReactionCombo = Number(raw.globalBest.maxReactionCombo) || 0;
            d.globalBest.maxKills = Number(raw.globalBest.maxKills) || 0;
            d.globalBest.fastestClear = Number(raw.globalBest.fastestClear) || 0;
        }
        if (raw.stats && typeof raw.stats === 'object') {
            for (const key of Object.keys(d.stats)) {
                if (key === 'bossFirstKill' || key === 'mapsPlayed') continue;
                if (typeof raw.stats[key] === 'number' && isFinite(raw.stats[key])) d.stats[key] = raw.stats[key];
            }
            if (raw.stats.bossFirstKill && typeof raw.stats.bossFirstKill === 'object') {
                d.stats.bossFirstKill = raw.stats.bossFirstKill;
            }
            if (Array.isArray(raw.stats.mapsPlayed)) {
                d.stats.mapsPlayed = raw.stats.mapsPlayed.filter(function (x) { return typeof x === 'string'; });
            }
        }
        if (raw.daily && typeof raw.daily === 'object') {
            for (const key of Object.keys(raw.daily)) {
                if (!/^D-\d{8}$/.test(key) || !raw.daily[key] || typeof raw.daily[key] !== 'object') continue;
                const e = raw.daily[key];
                d.daily[key] = {
                    bestTime: Number(e.bestTime) || 0,
                    bestLevel: Number(e.bestLevel) || 0,
                    maxKills: Number(e.maxKills) || 0,
                    cleared: !!e.cleared,
                    bestSeed: typeof e.bestSeed === 'string' ? e.bestSeed : key,
                };
            }
        }
        return d;
    }

    let data = blankData();

    function store() {
        try {
            if (typeof localStorage === 'undefined') return null;
            return localStorage.getItem(META_KEY);
        } catch (_) { return null; }
    }

    function persist() {
        try {
            if (typeof localStorage === 'undefined') return false;
            localStorage.setItem(META_KEY, JSON.stringify(data));
            return true;
        } catch (_) { return false; }
    }

    function init() {
        const raw = store();
        if (!raw) { data = blankData(); return data; }
        try {
            const parsed = sanitize(JSON.parse(raw));
            data = parsed || blankData();
            if (!parsed) persist(); // 损坏数据自动重置
        } catch (_) {
            data = blankData();
            persist();
        }
        return data;
    }

    function get() { return data; }

    function recordCodex(category, id) {
        if (!id || !data.codex[category]) return false;
        if (data.codex[category].indexOf(id) >= 0) return false;
        data.codex[category].push(id);
        persist();
        return true;
    }

    function unlockAchievement(id) {
        if (!id || data.achievements.indexOf(id) >= 0) return false;
        if (!ACHIEVEMENTS.some(function (a) { return a.id === id; })) return false;
        data.achievements.push(id);
        persist();
        return true;
    }

    // 仅返回满足条件的未解锁成就 ID，由 SR.Platform 统一解锁以触发提示回调
    function pendingAchievements() {
        return ACHIEVEMENTS.filter(function (a) {
            if (data.achievements.indexOf(a.id) >= 0) return false;
            switch (a.id) {
                case 'codex_boss_half': return data.codex.boss.length >= 5;
                case 'codex_relic_all': return data.codex.relic.length >= C.bonuses.relics.length;
                case 'all_elements': return Object.keys(C.elements.descriptions).every(function (k) {
                    return data.codex.element.indexOf(k) >= 0;
                });
                case 'five_maps': return data.stats.mapsPlayed.length >= C.dungeon.mapOrder.length;
                default: return false;
            }
        }).map(function (a) { return a.id; });
    }

    function syncAchievements() {
        const out = [];
        for (const id of pendingAchievements()) {
            if (SR.Platform && SR.Platform.unlockAchievement(id)) out.push(id);
            else if (unlockAchievement(id)) out.push(id);
        }
        return out;
    }

    function setStat(name, value) {
        if (typeof name !== 'string') return null;
        if (name.indexOf('bossFirstKill:') === 0) {
            const bossId = name.slice('bossFirstKill:'.length);
            if (!data.stats.bossFirstKill[bossId]) {
                data.stats.bossFirstKill[bossId] = true;
                data.stats.totalBossKills++;
                persist();
            }
            return data.stats.totalBossKills;
        }
        if (name.indexOf('mapStart:') === 0) {
            const mapId = name.slice('mapStart:'.length);
            if (C.dungeon.themes[mapId] && data.stats.mapsPlayed.indexOf(mapId) < 0) {
                data.stats.mapsPlayed.push(mapId);
                persist();
            }
            return data.stats.mapsPlayed.length;
        }
        if (typeof value === 'number' && isFinite(value)) {
            data.stats[name] = (Number(data.stats[name]) || 0) + value;
        } else {
            data.stats[name] = value;
        }
        persist();
        return data.stats[name];
    }

    function dailyKey(date) {
        const d = date instanceof Date ? date : new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return 'D-' + y + m + day;
    }

    function todayKey() { return dailyKey(new Date()); }

    function getDailyBest(key) { return data.daily[key || todayKey()] || null; }

    // 结算时写入个人最佳与统计；只写记录，不返回/修改任何战斗数值
    function recordRun(summary, game) {
        if (!summary || !summary.seed) return { newAchievements: [] };
        const prevSeed = game && game.previousRunSeed;
        const charId = game ? game.character.id : '';
        const themeId = game ? game.map.id : '';
        const newAchievements = [];
        const push = function (id) {
            if (SR.Platform && SR.Platform.unlockAchievement(id)) newAchievements.push(id);
            else if (unlockAchievement(id)) newAchievements.push(id);
        };

        data.stats.totalRuns++;
        data.stats.totalTime += summary.time || 0;
        data.globalBest.maxReactionCombo = Math.max(data.globalBest.maxReactionCombo, summary.maxReactionCombo || 0);
        data.globalBest.maxKills = Math.max(data.globalBest.maxKills, summary.kills || 0);
        if (summary.cleared) {
            const clearTime = Math.max(1, summary.time || 0);
            data.globalBest.fastestClear = data.globalBest.fastestClear
                ? Math.min(data.globalBest.fastestClear, clearTime) : clearTime;
            push('three_bosses');
        }
        if ((summary.maxReactionCombo || 0) >= 10) push('combo_10');
        if (summary.contract) push('contract');

        let isNewCharBest = false;
        if (charId && themeId) {
            if (!data.best[charId]) data.best[charId] = {};
            const prev = data.best[charId][themeId] || null;
            const better = !prev || (summary.time || 0) > prev.maxTime ||
                (summary.time || 0) === prev.maxTime && (summary.kills || 0) > prev.maxKills;
            if (better) {
                data.best[charId][themeId] = {
                    maxTime: summary.time || 0,
                    maxLevel: summary.level || 1,
                    maxKills: summary.kills || 0,
                    maxDps: summary.dps || 0,
                    cleared: !!summary.cleared,
                    bestSeed: summary.seed,
                };
                isNewCharBest = true;
                if (prev && prev.bestSeed === summary.seed) push('same_seed_pb');
            } else {
                prev.maxLevel = Math.max(prev.maxLevel || 0, summary.level || 1);
                prev.maxKills = Math.max(prev.maxKills || 0, summary.kills || 0);
                prev.maxDps = Math.max(prev.maxDps || 0, summary.dps || 0);
                prev.cleared = prev.cleared || !!summary.cleared;
            }
        }

        let isNewDailyBest = false;
        if (/^D-\d{8}$/.test(summary.seed)) {
            push('daily_challenge');
            const key = summary.seed;
            const prev = data.daily[key] || null;
            const better = !prev || (summary.time || 0) > prev.bestTime ||
                (summary.time || 0) === prev.bestTime && (summary.kills || 0) > prev.maxKills;
            if (better) {
                data.daily[key] = {
                    bestTime: summary.time || 0,
                    bestLevel: summary.level || 1,
                    maxKills: summary.kills || 0,
                    cleared: !!summary.cleared,
                    bestSeed: key,
                };
                isNewDailyBest = true;
            } else {
                prev.bestLevel = Math.max(prev.bestLevel || 0, summary.level || 1);
                prev.maxKills = Math.max(prev.maxKills || 0, summary.kills || 0);
                prev.cleared = prev.cleared || !!summary.cleared;
            }
        }

        for (const id of syncAchievements()) newAchievements.push(id);
        persist();
        return { newAchievements: newAchievements, isNewCharBest: isNewCharBest,
            isNewDailyBest: isNewDailyBest, prevSeed: prevSeed,
            dailyBest: /^D-\d{8}$/.test(summary.seed) ? getDailyBest(summary.seed) : null };
    }

    function clear() {
        data = blankData();
        try {
            if (typeof localStorage !== 'undefined') localStorage.removeItem(META_KEY);
        } catch (_) {}
        return data;
    }

    SR.Meta = {
        KEY: META_KEY,
        VERSION: META_VERSION,
        ACHIEVEMENTS: ACHIEVEMENTS,
        CODEX_CATEGORIES: CODEX_CATEGORIES,
        init: init,
        get: get,
        clear: clear,
        recordCodex: recordCodex,
        unlockAchievement: unlockAchievement,
        recordStat: setStat,
        setStat: setStat,
        recordRun: recordRun,
        syncAchievements: syncAchievements,
        dailyKey: dailyKey,
        todayKey: todayKey,
        getDailyBest: getDailyBest,
        codexTotals: function () {
            const C2 = SR.CONFIG;
            return {
                boss: C2.boss.roster.length,
                relic: C2.bonuses.relics.length,
                element: Object.keys(C2.elements.descriptions).length,
                fusion: C2.fusion.options.length,
                enemy: Object.keys(C2.enemies).filter(function (k) {
                    return C2.enemies[k] && typeof C2.enemies[k].hp === 'number';
                }).length,
                room: Object.keys(C2.ROOM_TYPES).length,
                affix: C2.enemies.affixes.length,
            };
        },
    };
})(window.SR);
