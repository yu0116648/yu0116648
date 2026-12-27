/* WebAudio 合成音效，零外部素材 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    let ctx = null;

    function ensure() {
        if (!ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return null;
            ctx = new AudioCtx();
        }
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
    }

    function tone(freq, duration, type, volume, slideTo) {
        if (SR.SFX.muted) return;
        const ac = ensure();
        if (!ac) return;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, ac.currentTime);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ac.currentTime + duration);
        gain.gain.setValueAtTime(volume || 0.08, ac.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start();
        osc.stop(ac.currentTime + duration);
    }

    SR.SFX = {
        muted: false,
        hit: function () { tone(240, 0.06, 'triangle', 0.045, 120); },
        hurt: function () { tone(160, 0.16, 'sawtooth', 0.09, 70); },
        pickup: function () { tone(660, 0.09, 'sine', 0.05, 980); },
        levelup: function () {
            tone(440, 0.14, 'sine', 0.08, 660);
            setTimeout(function () { tone(660, 0.22, 'sine', 0.08, 990); }, 110);
        },
        dash: function () { tone(520, 0.12, 'triangle', 0.06, 180); },
        reaction: function () { tone(780, 0.18, 'square', 0.05, 1180); },
        portal: function () { tone(330, 0.28, 'sine', 0.07, 880); },
        boss: function () { tone(110, 0.5, 'sawtooth', 0.1, 70); },
        death: function () { tone(220, 0.6, 'sawtooth', 0.1, 55); },
        victory: function () {
            [440, 554, 659, 880].forEach(function (f, i) {
                setTimeout(function () { tone(f, 0.28, 'sine', 0.07); }, i * 130);
            });
        },
    };
})(window.SR);
