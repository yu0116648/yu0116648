/* 纯规则：卡牌品质与幸运抽卡、元素反应、融合、属性展示 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const C = SR.CONFIG;

    SR.ROOM_TYPES = {
        combat: { name: '战斗房', icon: '⚔', color: '#6fb8ff', zone: null },
        quest: { name: '任务房', icon: '📜', color: '#ffbe4f', zone: 'quest' },
        elite: { name: '精英房', icon: '★', color: '#b57cff', zone: 'elite' },
        boss: { name: 'Boss 房', icon: '♛', color: '#ff5d73', zone: 'boss' },
    };

    // 元素 / 融合 / 元素系流派图标统一使用自绘矢量 SVG（与 Canvas 贴纸风一致）
    SR.ELEMENTS = {};
    C.elements.icons = {};
    for (const key of Object.keys(C.elements.descriptions)) {
        const icon = SR.Sprites.glyphSVG('element', key);
        C.elements.icons[key] = icon;
        SR.ELEMENTS[key] = Object.assign({ icon: icon, color: C.elements.colors[key] },
            C.elements.descriptions[key]);
    }
    for (const f of C.fusion.options) {
        f.icon = SR.Sprites.glyphSVG('fusion', f.id);
    }
    for (const key of Object.keys(C.signatureCards)) {
        for (const s of C.signatureCards[key]) {
            if (s.id === 'astral_blast') s.icon = SR.Sprites.glyphSVG('fusion', 'overload');
            else if (s.id === 'sun_chain') s.icon = SR.Sprites.glyphSVG('element', 'fire');
            else if (s.id === 'moon_frost') s.icon = SR.Sprites.glyphSVG('element', 'ice');
        }
    }

    SR.REACTIONS = {
        overload: { name: '过载', pair: '火 + 雷', desc: '范围爆炸，对护盾额外伤害' },
        shock_spread: { name: '感电扩散', pair: '冰 + 雷', desc: '连锁 +1，削弱减伤 Boss' },
        corrosive_burn: { name: '腐蚀燃烧', pair: '酸 + 火', desc: '持续伤害提升，破盾效率提升' },
        brittle: { name: '脆化', pair: '酸 + 冰', desc: '减速 + 易伤 20%' },
        conflict: { name: '冲突', pair: '火 + 冰', desc: '互相清除，本次伤害 -30%' },
    };

    SR.resolveReaction = function (a, b) {
        if (!a || !b || a === b) return null;
        const key = [a, b].sort().join('+');
        switch (key) {
        case 'fire+lightning': return 'overload';
        case 'ice+lightning': return 'shock_spread';
        case 'acid+fire': return 'corrosive_burn';
        case 'acid+ice': return 'brittle';
        case 'fire+ice': return 'conflict';
        default: return null; // 酸 + 雷不反应
        }
    };

    /* 按增幅 10%~50% 划分白 / 蓝 / 紫 / 红 */
    SR.cardTierFor = function (increase) {
        if (!(increase >= C.cards.minIncrease)) return C.cards.tiers[0];
        for (const tier of C.cards.tiers) {
            if (increase >= tier.min && increase < tier.max) return tier;
        }
        return C.cards.tiers[C.cards.tiers.length - 1];
    };

    /* 幸运提高高品质（高增幅）卡牌概率：返回值 0.10~0.50 */
    SR.rollCardIncrease = function (rng, luck, maxInc) {
        const bias = Math.min(C.cards.luckBiasCap, Math.max(0, luck) * C.cards.luckBiasPerPoint);
        const raw = rng.next();
        const shaped = Math.pow(raw, 1 - bias);
        const cap = maxInc === undefined || maxInc === null ? C.cards.maxIncrease : maxInc;
        const inc = C.cards.minIncrease + shaped * (cap - C.cards.minIncrease);
        return Math.round(Math.min(cap, Math.max(C.cards.minIncrease, inc)) * 100) / 100;
    };

    /* 抽取属性卡：攻击范围爆率明显降低，攻击间隔卡按减幅生效；极简主义赌约传 maxInc=0.29 只出白/蓝 */
    SR.drawStatCards = function (rng, stats, luck, count, opts) {
        const maxInc = opts ? opts.maxInc : undefined;
        let pool = C.cards.statKeys.filter(function (k) {
            if (k === 'lifesteal' && stats.lifesteal >= C.stats.lifestealCap) return false;
            if (k === 'magnet' && stats.magnet >= C.stats.magnetMaxDuration - 1) return false;
            if (k === 'attackIntervalMult' && stats.attackIntervalMult <= C.stats.attackIntervalMultMin + 0.01) return false;
            if (k === 'attackRange' && rng.next() < C.cards.attackRangeSkipChance) return false;
            return true;
        });
        if (pool.length < 3) {
            pool = C.cards.statKeys.filter(function (k) {
                return !(k === 'lifesteal' && stats.lifesteal >= C.stats.lifestealCap);
            });
        }
        const keys = rng.shuffle(pool);
        const cards = [];
        const n = Math.min(count || C.cards.choicesPerLevel, keys.length);
        for (let i = 0; i < n; ++i) {
            const key = keys[i];
            const meta = C.statMeta[key];
            const inc = SR.rollCardIncrease(rng, luck, maxInc);
            const before = stats[key];
            let after = before;
            let desc = meta.desc;
            if (key === 'magnet') {
                after = Math.min(C.stats.magnetMaxDuration, before + C.stats.magnetDuration);
                desc = '激活 ' + C.stats.magnetDuration + ' 秒经验球吸附 · 吸附半径 ' +
                    Math.round(C.stats.magnetBaseRadius * (1 + inc)) + 'px';
            } else if (key === 'attackIntervalMult') {
                after = Math.max(C.stats.attackIntervalMultMin,
                    Math.round(before * (1 - inc * C.stats.attackIntervalCardFactor) * 1000) / 1000);
            } else {
                const delta = Math.max(meta.cardBase, before) * inc;
                after = before + delta;
            }
            if (key === 'critRate') after = Math.min(C.stats.critRateCap, after);
            if (key === 'lifesteal') after = Math.min(C.stats.lifestealCap, after);
            cards.push({
                id: 'card_' + key,
                statKey: key,
                statName: meta.name,
                desc: desc,
                inc: inc,
                tier: SR.cardTierFor(inc),
                before: before,
                after: after,
                delta: after - before,
            });
        }
        return cards;
    };

    /* 三选一升级：未选定专属流派时必带 1 张角色特色卡（选一后另一分支不再刷新） */
    SR.drawUpgradeOptions = function (rng, stats, luck, signatureChoice, count, opts) {
        const n = count || C.cards.choicesPerLevel;
        const statCards = SR.drawStatCards(rng, stats, luck, n, opts);
        const pool = C.signatureCards[stats.signatureChar || 'reginald'] || [];
        if (signatureChoice || !pool.length) return statCards;
        const pick = pool[Math.floor(rng.next() * pool.length)];
        const inc = SR.rollCardIncrease(rng, luck, opts && opts.maxInc);
        return [{
            kind: 'signature',
            id: pick.id,
            statKey: null,
            statName: pick.name,
            icon: pick.icon,
            desc: pick.desc,
            inc: inc,
            tier: SR.cardTierFor(inc),
            before: 0,
            after: 1,
            delta: 1,
        }].concat(statCards.slice(0, n - 1));
    };

    SR.formatStat = function (key, value) {
        const meta = C.statMeta[key];
        if (!meta) return String(value);
        if (meta.format === 'percent') return Math.round(value * 1000) / 10 + '%';
        if (meta.format === 'mult') return '×' + value.toFixed(2);
        if (meta.format === 'interval') return '×' + value.toFixed(2);
        if (meta.format === 'duration') return (Math.round(value * 10) / 10) + 's';
        return String(Math.round(value));
    };

    SR.formatStatDelta = function (key, delta) {
        const meta = C.statMeta[key];
        if (!meta) return '+' + delta;
        if (key === 'attackIntervalMult' || (meta && meta.format === 'interval')) {
            return '-' + (Math.round(-delta * 1000) / 10) + '%';
        }
        if (meta.format === 'duration') return '+' + (Math.round(delta * 10) / 10) + 's';
        if (meta.format === 'percent') return '+' + (Math.round(delta * 1000) / 10) + '%';
        if (meta.format === 'mult') return '+×' + delta.toFixed(2);
        return '+' + Math.round(delta);
    };

    /* 常规伤害与暴击伤害（由基础伤害、技能伤害、暴击伤害倍率共同决定） */
    SR.normalDamageOf = function (stats) {
        const raw = stats.skillDamage * C.stats.normalSkillFactor + stats.baseDamage * C.stats.normalBaseFactor;
        return raw * (C.stats.damageScale === undefined ? 1 : C.stats.damageScale);
    };

    SR.critDamageOf = function (stats) {
        return SR.normalDamageOf(stats) * stats.critDamage;
    };

    SR.fusionFor = function (id) {
        return C.fusion.options.find(function (f) { return f.id === id; }) || null;
    };

    /* 动态视口：桌面默认 1080×640，手机全屏时切换为实际可用屏幕尺寸以放大可视地图 */
    let viewport = { w: C.canvas.viewWidth, h: C.canvas.viewHeight };
    SR.setViewport = function (w, h) {
        viewport = { w: Math.max(240, Math.round(w)), h: Math.max(180, Math.round(h)) };
    };
    SR.viewport = function () {
        return viewport;
    };

    /* 镜头：首领战时将首领与玩家同时纳入视野，避免被顶部 Boss 血条遮挡 */
    SR.cameraFor = function (game, vp) {
        vp = vp || SR.viewport();
        const viewW = vp.w;
        const viewH = vp.h;
        let fx = game.player.x;
        let fy = game.player.y;
        let yOffset = viewH / 2;
        if (game.boss) {
            fx = game.boss.x * 0.7 + fx * 0.3;
            fy = game.boss.y * 0.7 + fy * 0.3;
            yOffset = viewH * 0.52;
        }
        return {
            x: Math.max(0, Math.min(Math.max(0, C.canvas.roomWidth - viewW), fx - viewW / 2)),
            y: Math.max(0, Math.min(Math.max(0, C.canvas.roomHeight - viewH), fy - yOffset)),
        };
    };
})(window.SR);
