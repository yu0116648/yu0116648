/* mulberry32：同一 seed 必然复现同一局 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    SR.hashSeed = function (text) {
        let h = 2166136261 >>> 0;
        const s = String(text);
        for (let i = 0; i < s.length; ++i) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        return h >>> 0;
    };

    SR.createRng = function (seed) {
        let a = (typeof seed === 'number' ? seed : SR.hashSeed(seed)) >>> 0;
        if (a === 0) a = 0x9e3779b9;
        const next = function () {
            a = (a + 0x6d2b79f5) >>> 0;
            let t = a;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        return {
            next: next,
            int: function (min, max) { return min + Math.floor(next() * (max - min + 1)); },
            range: function (min, max) { return min + next() * (max - min); },
            chance: function (p) { return next() < p; },
            pick: function (arr) { return arr[Math.floor(next() * arr.length)]; },
            getState: function () { return a; },
            setState: function (s) {
                a = (Number(s) >>> 0) || 0x9e3779b9;
            },
            shuffle: function (arr) {
                const out = arr.slice();
                for (let i = out.length - 1; i > 0; --i) {
                    const j = Math.floor(next() * (i + 1));
                    const tmp = out[i];
                    out[i] = out[j];
                    out[j] = tmp;
                }
                return out;
            },
        };
    };
})(window.SR);
