/* WebAudio 程序化背景音乐与分层音效，零外部素材（AI 生成） */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    let ctx = null;
    let musicGain = null;
    let sfxGain = null;
    let noiseBuffer = null;
    let scheduler = null;
    let mode = 'menu';
    let step = 0;
    let nextNoteTime = 0;
    let mutedFlag = false;

    const BPM = { menu: 92, battle: 112, boss: 132, result: 84 };
    const CHORDS = {
        menu: [[62, 66, 69, 74], [59, 62, 66, 71], [55, 59, 62, 67], [57, 61, 64, 69]],
        battle: [[62, 66, 69, 74], [59, 62, 66, 71], [55, 59, 62, 67], [57, 61, 64, 69]],
        boss: [[62, 65, 69, 74], [58, 62, 65, 70], [55, 58, 62, 67], [57, 61, 64, 69]],
        result: [[62, 66, 69, 74], [57, 61, 64, 69], [55, 59, 62, 67], [62, 66, 69, 74]],
    };
    const midi = function (n) { return 440 * Math.pow(2, (n - 69) / 12); };

    function ensure() {
        if (!ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return null;
            ctx = new AudioCtx();
            musicGain = ctx.createGain();
            sfxGain = ctx.createGain();
            musicGain.gain.value = mutedFlag ? 0 : 0.34;
            sfxGain.gain.value = mutedFlag ? 0 : 0.9;
            musicGain.connect(ctx.destination);
            sfxGain.connect(ctx.destination);
            const len = Math.floor(ctx.sampleRate * 0.5);
            noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
            const data = noiseBuffer.getChannelData(0);
            for (let i = 0; i < len; ++i) data[i] = Math.random() * 2 - 1;
        }
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
    }

    function note(freq, start, dur, type, vol, dest, attack) {
        const ac = ensure();
        if (!ac || mutedFlag) return;
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, start);
        const a = attack === undefined ? 0.012 : attack;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(vol, start + a);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        osc.connect(gain);
        gain.connect(dest || sfxGain);
        osc.start(start);
        osc.stop(start + dur + 0.02);
    }

    function noise(start, dur, vol, filterFreq) {
        const ac = ensure();
        if (!ac || mutedFlag || !noiseBuffer) return;
        const src = ac.createBufferSource();
        src.buffer = noiseBuffer;
        const filter = ac.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = filterFreq || 900;
        const gain = ac.createGain();
        gain.gain.setValueAtTime(vol, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(sfxGain);
        src.start(start);
        src.stop(start + dur + 0.02);
    }

    function tone(freq, duration, type, volume, slideTo, delay) {
        const ac = ensure();
        if (!ac || mutedFlag) return;
        const t = ac.currentTime + (delay || 0);
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, t);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + duration);
        gain.gain.setValueAtTime(volume || 0.08, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
        osc.connect(gain);
        gain.connect(sfxGain);
        osc.start(t);
        osc.stop(t + duration + 0.02);
    }

    /* 8 分音符步进的柔和幻想风 BGM：琶音 + 铺底和弦 + 低音 + 轻打击 */
    function scheduleStep(sIndex, time) {
        const chord = CHORDS[mode][Math.floor(sIndex / 8) % 4];
        const beat = sIndex % 8;
        const arp = [0, 1, 2, 3, 2, 1, 3, 2];
        const isBoss = mode === 'boss';
        const quiet = mode === 'menu' || mode === 'result';

        // 琶音主旋律：带一点八度跳跃，柔和不刺耳
        const arpNote = chord[arp[beat]] + (beat === 6 ? 12 : 0);
        note(midi(arpNote), time, isBoss ? 0.2 : 0.32,
            isBoss ? 'triangle' : 'sine', quiet ? 0.09 : 0.12, musicGain, 0.01);

        // 每小节铺底和弦与低音
        if (beat === 0) {
            chord.forEach(function (n, i) {
                note(midi(n - 12), time, 1.8, 'triangle', quiet ? 0.035 : 0.05, musicGain, 0.18);
            });
            note(midi(chord[0] - 24), time, 0.9, 'sine', isBoss ? 0.18 : 0.13, musicGain, 0.02);
        }
        if (beat === 4) {
            note(midi(chord[0] - 24), time, 0.75, 'sine', isBoss ? 0.15 : 0.1, musicGain, 0.02);
        }
        if (isBoss && beat % 2 === 0) {
            note(midi(chord[0] - 24), time, 0.28, 'sawtooth', 0.045, musicGain, 0.01);
        }

        // 轻打击：战斗/Boss 才有，音量压低避免盖过音效
        if (!quiet && (beat === 0 || beat === 4)) {
            note(isBoss ? 92 : 84, time, 0.14, 'sine', 0.16, musicGain, 0.005);
        }
        if (!quiet && beat % 2 === 1) {
            const h = ctx.createBufferSource();
            h.buffer = noiseBuffer;
            const hp = ctx.createBiquadFilter();
            hp.type = 'highpass'; hp.frequency.value = 6500;
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.018, time);
            g.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
            h.connect(hp); hp.connect(g); g.connect(musicGain);
            h.start(time); h.stop(time + 0.05);
        }
    }

    function tick() {
        if (!ctx || !musicGain) return;
        const interval = 30 / BPM[mode]; // 8 分音符时长
        while (nextNoteTime < ctx.currentTime + 0.35) {
            scheduleStep(step, nextNoteTime);
            nextNoteTime += interval;
            step++;
        }
    }

    function startMusic(nextMode) {
        const ac = ensure();
        if (!ac) return;
        mode = CHORDS[nextMode] ? nextMode : 'battle';
        if (!scheduler) {
            step = 0;
            nextNoteTime = ac.currentTime + 0.06;
            scheduler = setInterval(tick, 110);
        }
    }

    function setMusicMode(nextMode) {
        if (!CHORDS[nextMode] || nextMode === mode) return;
        mode = nextMode;
        // 尚未由用户手势启动音乐时只记录场景，避免提前创建 AudioContext 触发自动播放警告
        if (scheduler) {
            step = Math.ceil(step / 8) * 8; // 下次从小节头切换，和声不断裂
        }
    }

    function stopMusic() {
        if (scheduler) { clearInterval(scheduler); scheduler = null; }
    }

    SR.SFX = {
        get muted() { return mutedFlag; },
        set muted(v) {
            mutedFlag = !!v;
            if (ctx && musicGain) {
                musicGain.gain.setTargetAtTime(mutedFlag ? 0 : 0.34, ctx.currentTime, 0.06);
                sfxGain.gain.setTargetAtTime(mutedFlag ? 0 : 0.9, ctx.currentTime, 0.04);
            }
        },
        startMusic: startMusic,
        setMusicMode: setMusicMode,
        stopMusic: stopMusic,

        hit: function (crit) {
            const ac = ensure();
            if (!ac || mutedFlag) return;
            tone(240, 0.06, 'triangle', 0.045, 120);
            noise(ac.currentTime, 0.035, 0.026, 1400);
            if (crit) {
                tone(980, 0.12, 'sine', 0.06, 1480, 0.01);
                tone(1320, 0.1, 'triangle', 0.035, 1760, 0.04);
            }
        },
        crit: function () { tone(980, 0.12, 'sine', 0.06, 1480); },
        hurt: function () {
            tone(160, 0.16, 'sawtooth', 0.09, 70);
            const ac = ensure();
            if (ac) noise(ac.currentTime, 0.08, 0.04, 500);
        },
        pickup: function () { tone(660, 0.09, 'sine', 0.05, 980); },
        heal: function () {
            tone(523, 0.18, 'sine', 0.05, 659);
            tone(784, 0.22, 'sine', 0.045, 988, 0.09);
        },
        magnet: function () {
            [523, 659, 784, 1046].forEach(function (f, i) {
                tone(f, 0.16, 'sine', 0.04, f * 1.1, i * 0.045);
            });
        },
        meteor: function () {
            tone(520, 0.22, 'triangle', 0.055, 140);
            const ac = ensure();
            if (!ac || mutedFlag) return;
            tone(96, 0.24, 'sine', 0.1, 48, 0.16);
            noise(ac.currentTime + 0.16, 0.14, 0.045, 600);
        },
        card: function () {
            [523, 659, 784, 1046].forEach(function (f, i) {
                tone(f, 0.28, 'sine', 0.06, null, i * 0.06);
            });
        },
        levelup: function () {
            tone(440, 0.14, 'sine', 0.08, 660);
            tone(660, 0.22, 'sine', 0.08, 990, 0.11);
            tone(880, 0.3, 'triangle', 0.05, 1320, 0.2);
        },
        dash: function () {
            tone(520, 0.12, 'triangle', 0.06, 180);
            const ac = ensure();
            if (ac) noise(ac.currentTime, 0.09, 0.025, 1800);
        },
        reaction: function (pitch) {
            const p = Math.min(1.5, Math.max(1, pitch || 1));
            tone(780 * p, 0.18, 'square', 0.045, 1180 * p);
            tone(1040 * p, 0.12, 'sine', 0.025, 1480 * p, 0.03);
        },
        portal: function () { tone(330, 0.28, 'sine', 0.07, 880); },
        bossSpawn: function () {
            const ac = ensure();
            if (!ac || mutedFlag) return;
            [110, 165, 220].forEach(function (f) {
                note(f, ac.currentTime, 0.9, 'sawtooth', 0.05, sfxGain, 0.16);
            });
            tone(220, 0.55, 'triangle', 0.06, 110, 0.05);
        },
        shieldBreak: function () {
            [1240, 980, 720].forEach(function (f, i) {
                tone(f, 0.16, 'triangle', 0.05, f * 0.65, i * 0.045);
            });
            const ac = ensure();
            if (ac) noise(ac.currentTime, 0.12, 0.04, 2200);
        },
        boss: function () { tone(110, 0.5, 'sawtooth', 0.1, 70); },
        death: function () { tone(220, 0.6, 'sawtooth', 0.1, 55); },
        victory: function () {
            [440, 554, 659, 880, 1108].forEach(function (f, i) {
                tone(f, 0.32, 'sine', 0.07, null, i * 0.12);
            });
        },
    };
})(window.SR);
