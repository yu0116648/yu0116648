/* 平台适配层：默认 web 实现，预留 Steam（Electron / Tauri + window.Steamworks）接入点
 * 日后接入真实 SDK 时只替换 adapter，不改 engine.js 与 ui.js。
 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const webAdapter = {
        unlockAchievement: function (id) {
            return SR.Meta ? SR.Meta.unlockAchievement(id) : false;
        },
        setStat: function (name, value) {
            return SR.Meta ? SR.Meta.recordStat(name, value) : null;
        },
        saveSnapshot: function (data) {
            return SR.Game ? SR.Game.saveSnapshot(data) : false;
        },
        loadSnapshot: function () {
            return SR.Game ? SR.Game.loadSnapshot() : null;
        },
        clearSnapshot: function () {
            if (SR.Game) SR.Game.clearSnapshot();
        },
    };

    let adapter = webAdapter;
    let achievementHook = null;

    SR.Platform = {
        init: function () {
            if (SR.Meta && SR.Meta.init) SR.Meta.init();
            // Steam 预留接入点：宿主注入 window.Steamworks = { available: true, adapter: {...} } 即切换实现
            const steam = typeof window !== 'undefined' ? window.Steamworks : null;
            if (steam && steam.available && steam.adapter) adapter = steam.adapter;
            return this;
        },
        useAdapter: function (custom) {
            if (custom && typeof custom === 'object') adapter = custom;
        },
        onAchievement: function (fn) {
            achievementHook = typeof fn === 'function' ? fn : null;
        },
        unlockAchievement: function (id) {
            const ok = !!(adapter.unlockAchievement && adapter.unlockAchievement(id));
            if (ok && achievementHook) achievementHook(id);
            return ok;
        },
        setStat: function (name, value) {
            return adapter.setStat ? adapter.setStat(name, value) : null;
        },
        saveSnapshot: function (data) {
            return adapter.saveSnapshot ? adapter.saveSnapshot(data) : false;
        },
        loadSnapshot: function () {
            return adapter.loadSnapshot ? adapter.loadSnapshot() : null;
        },
        clearSnapshot: function () {
            if (adapter.clearSnapshot) adapter.clearSnapshot();
        },
        isSteam: function () { return adapter !== webAdapter; },
        WEB_ADAPTER: webAdapter,
    };
})(window.SR);
