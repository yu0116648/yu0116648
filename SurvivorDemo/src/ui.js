/* 界面控制：菜单、血条 / 经验条、基础属性面板、卡牌 / 元素 / 融合 / 任务交互 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const C = SR.CONFIG;
    const $ = function (id) { return document.getElementById(id); };
    const clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };

    function formatTime(sec) {
        const s = Math.max(0, Math.floor(sec));
        return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
    }

    class App {
        constructor() {
            this.selectedChar = C.characters[0].id;
            this.selectedMode = C.characters[0].attackType;
            this.selectedTheme = 'hall';
            this.game = null;
            this.renderer = new SR.Renderer($('canvas'));
            this.lastPhase = '';
            this.mobileUI = this.detectMobileUI();
            this.pseudoFullscreen = false;
            this.landscapeMode = false;
            this.landscapeRequested = false;
            if (this.mobileUI) document.body.classList.add('mobile-ui');
            this.panelOpen = !this.mobileUI;
            this.buildMenu();
            this.bindMenu();
            this.refreshContinueBtn();
            this.bindGameControls();
            this.bindTouchControls();
            this.showScreen('menu');
            SR.SFX && SR.SFX.setMusicMode && SR.SFX.setMusicMode('menu');
            this.syncViewport();
            window.addEventListener('resize', () => this.syncViewport());
            window.addEventListener('orientationchange', () => this.syncViewport());
            document.addEventListener('fullscreenchange', () => this.syncViewport());
        }

        detectMobileUI() {
            if (/[?&]mobile=1/.test(window.location.search)) return true;
            const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
            const touch = (navigator.maxTouchPoints || 0) > 0;
            const ua = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger|QQ\/|UCBrowser/i
                .test(navigator.userAgent || '');
            return coarse || ua || (touch && window.innerWidth <= 1024);
        }

        syncViewport() {
            // 物理方向已转为横屏时，自动退出软件旋转，直接使用原生横屏铺满
            if (this.landscapeMode && window.innerWidth > window.innerHeight) {
                this.landscapeMode = false;
                document.body.classList.remove('landscape-mode');
                this.pseudoFullscreen = true;
                document.body.classList.add('pseudo-fullscreen');
            }
            const full = !!document.fullscreenElement || this.pseudoFullscreen || this.landscapeMode;
            document.body.classList.toggle('is-fullscreen', full);
            const wrap = $('arena-wrap');
            if (!wrap) return;
            const w = Math.max(240, Math.round(wrap.offsetWidth || C.canvas.viewWidth));
            const h = this.mobileUI
                ? Math.max(180, Math.round(wrap.offsetHeight || window.innerHeight))
                : Math.round(w * C.canvas.viewHeight / C.canvas.viewWidth);
            SR.setViewport(w, h);
            const fsBtn = $('fullscreenBtn');
            if (fsBtn) fsBtn.textContent = full ? '⤢ 退出横屏' : '↻ 横屏';
        }

        /* 一键切换横屏：原生全屏 + 锁定横屏优先，静默失败或不支持时软件旋转为横屏视图 */
        toggleFullscreen() {
            const active = document.fullscreenElement || this.pseudoFullscreen || this.landscapeMode;
            if (active) {
                this.exitFullscreen();
                return;
            }
            this.landscapeRequested = true;
            const el = document.documentElement;
            const req = el.requestFullscreen || el.webkitRequestFullscreen;
            if (req) {
                try {
                    const p = req.call(el);
                    if (p && p.then) {
                        p.then(() => {
                            this.lockLandscape();
                            this.syncViewport();
                        }).catch(() => {
                            if (this.landscapeRequested) this.fallbackLandscape();
                        });
                    } else {
                        this.lockLandscape();
                        this.syncViewport();
                    }
                } catch (_) {
                    if (this.landscapeRequested) this.fallbackLandscape();
                }
                // 部分手机 WebView 的 requestFullscreen 会静默忽略，超时后强制回退
                setTimeout(() => {
                    if (this.landscapeRequested && !document.fullscreenElement &&
                        !this.pseudoFullscreen && !this.landscapeMode) {
                        this.fallbackLandscape();
                    }
                }, 400);
            } else {
                this.fallbackLandscape();
            }
        }

        lockLandscape() {
            const lock = screen.orientation && screen.orientation.lock;
            if (!lock) {
                if (window.innerWidth <= window.innerHeight && this.game) {
                    this.game.setBanner('请将手机旋转至横屏以获得完整视野', 2.2);
                }
                return;
            }
            try {
                const p = lock.call(screen.orientation, 'landscape');
                if (p && p.catch) p.catch(() => {
                    if (window.innerWidth <= window.innerHeight && this.game) {
                        this.game.setBanner('请将手机旋转至横屏以获得完整视野', 2.2);
                    }
                });
            } catch (_) { /* 锁定失败时提示旋转设备 */ }
        }

        /* 原生全屏不可用：已是横屏就铺满，仍是竖屏则把整个游戏画面旋转 90° 模拟横屏 */
        fallbackLandscape() {
            this.landscapeRequested = false;
            if (window.innerWidth > window.innerHeight) this.enablePseudoFullscreen();
            else this.enableLandscapeMode();
        }

        enablePseudoFullscreen() {
            this.landscapeRequested = false;
            this.pseudoFullscreen = true;
            this.landscapeMode = false;
            document.body.classList.add('pseudo-fullscreen');
            document.body.classList.remove('landscape-mode');
            this.syncViewport();
        }

        enableLandscapeMode() {
            this.landscapeRequested = false;
            this.landscapeMode = true;
            this.pseudoFullscreen = false;
            document.body.classList.add('landscape-mode');
            document.body.classList.remove('pseudo-fullscreen');
            this.syncViewport();
            if (this.game) this.game.setBanner('已切换横屏视图 · 横持手机可启用系统横屏', 4.0);
        }

        exitFullscreen() {
            this.landscapeRequested = false;
            this.landscapeMode = false;
            this.pseudoFullscreen = false;
            document.body.classList.remove('landscape-mode', 'pseudo-fullscreen');
            const exit = document.exitFullscreen || document.webkitExitFullscreen;
            if (exit && document.fullscreenElement) {
                try {
                    const p = exit.call(document);
                    if (p && p.catch) p.catch(function () {});
                } catch (_) {}
            }
            this.syncViewport();
        }

        showScreen(name) {
            ['menu', 'game', 'result'].forEach(function (s) {
                $(s).classList.toggle('hidden', s !== name);
            });
        }

        buildMenu() {
            const charWrap = $('characterCards');
            charWrap.innerHTML = '';
            C.characters.forEach((ch) => {
                const weapon = C.weapons[ch.weaponId];
                const btn = document.createElement('button');
                btn.className = 'pick-card' + (ch.id === this.selectedChar ? ' selected' : '');
                btn.style.setProperty('--accent', ch.color);
                btn.innerHTML =
                    '<div class="pick-head"><div class="pick-icon">' + ch.icon + '</div>' +
                    '<div><div class="pick-name">' + ch.name + '</div>' +
                    '<div class="pick-title">' + ch.title + ' · ' +
                    (ch.attackType === 'melee' ? '近战' : '远程法术') + '</div></div>' +
                    '<canvas class="char-portrait" width="72" height="80"></canvas></div>' +
                    '<p class="pick-desc">' + ch.desc + '</p>' +
                    '<div class="char-tags"><span>' + weapon.icon + ' ' + weapon.name + '</span>' +
                    '<span>HP ' + Math.round(C.player.baseHp * ch.hpMult) + '</span></div>' +
                    '<span class="pick-passive">天赋：' + ch.talent + '</span>' +
                    '<span class="pick-passive">流派：' + (C.signatureCards[ch.id] || [])
                        .map(function (s) { return s.icon + ' ' + s.name; }).join(' / ') + '（互斥）</span>';
                const portrait = btn.querySelector('canvas');
                const pctx = portrait.getContext('2d');
                pctx.save();
                pctx.translate(36, 46);
                pctx.scale(1.35, 1.35);
                SR.Sprites.drawPlayer(pctx, 0, 0, ch.id, -0.35, 0.4, {});
                pctx.restore();
                btn.addEventListener('click', () => {
                    this.selectedChar = ch.id;
                    this.selectedMode = ch.attackType;
                    this.buildMenu();
                });
                charWrap.appendChild(btn);
            });

            const modeWrap = $('modeCards');
            modeWrap.innerHTML = '';
            [
                { id: 'ranged', name: '远程法术', icon: '✧', desc: '自动释放法术追踪 / 穿透 / 爆发' },
                { id: 'melee', name: '近战武器', icon: '⚔', desc: '自动挥砍与旋转，贴身高压输出' },
            ].forEach((m) => {
                const btn = document.createElement('button');
                btn.className = 'pick-card' + (m.id === this.selectedMode ? ' selected' : '');
                btn.style.setProperty('--accent', m.id === 'ranged' ? '#7bdff2' : '#ff8fab');
                btn.innerHTML =
                    '<div class="pick-head"><div class="pick-icon">' + m.icon + '</div>' +
                    '<div><div class="pick-name">' + m.name + '</div>' +
                    '<div class="pick-title">' + (m.id === 'ranged' ? '法术' : '常规武器') + '</div></div></div>' +
                    '<p class="pick-desc">' + m.desc + '</p>';
                btn.addEventListener('click', () => {
                    this.selectedMode = m.id;
                    this.buildMenu();
                });
                modeWrap.appendChild(btn);
            });

            const themeWrap = $('themeCards');
            themeWrap.innerHTML = '';
            const mapIcons = { hall: '◈', corridor: '☾', forge: '♨', frost: '✧', sanctum: '✦' };
            C.dungeon.mapOrder.forEach((key, idx) => {
                const th = C.dungeon.themes[key];
                const btn = document.createElement('button');
                btn.className = 'pick-card' + (key === this.selectedTheme ? ' selected' : '');
                btn.style.setProperty('--accent', th.accent);
                btn.innerHTML =
                    '<div class="pick-head"><div class="pick-icon">' + (mapIcons[key] || '◈') + '</div>' +
                    '<div><div class="pick-name">' + (idx + 1) + '. ' + th.name + '</div>' +
                    '<div class="pick-title">难度 ×' + th.difficulty.toFixed(2) + '</div></div></div>' +
                    '<p class="pick-desc">' + th.desc + '</p>' +
                    '<div class="pick-title" style="margin-top:6px">' + th.feature + '</div>';
                btn.addEventListener('click', () => {
                    this.selectedTheme = key;
                    this.buildMenu();
                });
                themeWrap.appendChild(btn);
            });
        }

        refreshContinueBtn() {
            const snap = SR.Game && SR.Game.loadSnapshot ? SR.Game.loadSnapshot() : null;
            $('continueBtn').classList.toggle('hidden', !snap);
            $('startBtn').innerHTML = snap ? '开始新游戏 <span>→</span>' : '开始冒险 <span>→</span>';
        }

        continueSnapshot() {
            const data = SR.Game && SR.Game.loadSnapshot ? SR.Game.loadSnapshot() : null;
            if (!data) { this.refreshContinueBtn(); return; }
            const g = new SR.Game({
                seed: data.seedText, characterId: data.characterId,
                themeId: data.themeId, attackMode: data.attackMode,
            }, (game) => this.onGamePhase(game));
            if (!g.restore(data)) { this.refreshContinueBtn(); return; }
            this.game = g;
            this.selectedChar = data.characterId;
            this.selectedTheme = data.themeId;
            this.selectedMode = data.attackMode;
            this.lastPhase = '';
            this.showScreen('game');
            SR.SFX && SR.SFX.startMusic && SR.SFX.startMusic(g.boss ? 'boss' : 'battle');
            $('game').querySelector('.game-layout').classList.toggle('panel-collapsed', !this.panelOpen);
            $('canvas').focus();
            this.syncViewport();
            this.syncPanels();
            this.syncHUD();
            g.setBanner('已恢复上次暂停进度', 1.4);
        }

        bindMenu() {
            $('continueBtn').addEventListener('click', () => this.continueSnapshot());
            $('randomSeedBtn').addEventListener('click', () => {
                $('seedInput').value = String(Math.floor(Math.random() * 99999999));
            });
            $('randomCharBtn').addEventListener('click', () => {
                const pick = C.characters[Math.floor(Math.random() * C.characters.length)];
                this.selectedChar = pick.id;
                this.selectedMode = pick.attackType;
                this.buildMenu();
            });
            $('startBtn').addEventListener('click', () => {
                const seed = $('seedInput').value.trim() || '20261226';
                this.startGame(seed, this.selectedChar, this.selectedTheme, this.selectedMode);
            });
            $('seedInput').addEventListener('keydown', (e) => {
                if (e.code === 'Enter' || e.code === 'NumpadEnter') $('startBtn').click();
            });
            $('backMenuBtn').addEventListener('click', () => {
                this.game = null;
                this.showScreen('menu');
                SR.SFX && SR.SFX.setMusicMode && SR.SFX.setMusicMode('menu');
                this.refreshContinueBtn();
            });
            $('sameSeedBtn').addEventListener('click', () => {
                const seed = $('restartSeed').value.trim() || (this.game ? this.game.seedText : '20261226');
                this.startGame(seed, this.selectedChar, this.selectedTheme, this.selectedMode);
            });
            $('newSeedBtn').addEventListener('click', () => {
                const seed = String(Math.floor(Math.random() * 99999999));
                $('restartSeed').value = seed;
                this.startGame(seed, this.selectedChar, this.selectedTheme, this.selectedMode);
            });
        }

        startGame(seed, characterId, themeId, mode) {
            SR.Game && SR.Game.clearSnapshot && SR.Game.clearSnapshot();
            this.selectedChar = characterId;
            this.selectedTheme = themeId;
            this.selectedMode = mode || C.characters.find(function (c) { return c.id === characterId; }).attackType;
            $('seedInput').value = seed;
            this.game = new SR.Game({
                seed: seed, characterId: characterId, themeId: themeId, attackMode: this.selectedMode,
            }, (g) => this.onGamePhase(g));
            this.lastPhase = '';
            this.showScreen('game');
            SR.SFX && SR.SFX.startMusic && SR.SFX.startMusic('battle');
            $('game').querySelector('.game-layout').classList.toggle('panel-collapsed', !this.panelOpen);
            $('canvas').focus();
            this.syncViewport();
            this.syncPanels();
            this.syncHUD();
        }

        onGamePhase(game) {
            if (this.lastPhase !== game.phase) {
                this.lastPhase = game.phase;
                this.syncPanels();
            }
            this.syncMusic(game);
            this.syncHUD();
        }

        syncMusic(game) {
            if (!SR.SFX || !SR.SFX.setMusicMode) return;
            const next = game.phase === 'result' ? 'result'
                : game.boss ? 'boss' : 'battle';
            SR.SFX.setMusicMode(next);
        }

        clearInput() {
            if (!this.game) return;
            const input = this.game.input;
            input.up = input.down = input.left = input.right = input.dash = input.pointerDown = false;
            input.stickX = input.stickY = 0;
            const knob = $('joyKnob');
            if (knob) knob.style.transform = '';
        }

        bindGameControls() {
            const navCodes = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab', 'NumpadEnter'];
            const keyState = (e, down) => {
                const g = this.game;
                if (!g) return;
                const code = e.code || '';
                const key = (e.key || '').toLowerCase();
                if (code === 'KeyW' || code === 'ArrowUp' || key === 'w' || key === 'arrowup') {
                    g.input.up = down;
                }
                if (code === 'KeyS' || code === 'ArrowDown' || key === 's' || key === 'arrowdown') {
                    g.input.down = down;
                }
                if (code === 'KeyA' || code === 'ArrowLeft' || key === 'a' || key === 'arrowleft') {
                    g.input.left = down;
                }
                if (code === 'KeyD' || code === 'ArrowRight' || key === 'd' || key === 'arrowright') {
                    g.input.right = down;
                }
                if (down && (code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight' ||
                    key === ' ' || key === 'shift')) {
                    g.input.dash = true;
                }
            };
            const togglePause = () => {
                const g = this.game;
                if (!g) return;
                if (g.phase === 'playing' || g.paused) {
                    g.paused = !g.paused;
                    if (g.paused) this.clearInput();
                    this.syncPanels();
                }
            };
            const onKeyDown = (e) => {
                const g = this.game;
                if (!g || e.isComposing) return;
                const code = e.code || '';
                const key = (e.key || '').toLowerCase();
                if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
                    if (code === 'Enter' || code === 'NumpadEnter') {
                        e.preventDefault();
                        if (g.phase === 'result') g.finishRun(true);
                    }
                    return;
                }
                if (navCodes.indexOf(code) >= 0) e.preventDefault();

                if (code === 'Escape' || key === 'escape') {
                    if (g.phase === 'playing' || g.paused) togglePause();
                    else if (g.phase === 'boss_clear' || g.phase === 'victory_choice') {
                        g.finishRun(true);
                    }
                    return;
                }
                if (code === 'KeyP' || key === 'p') { togglePause(); return; }
                if (code === 'KeyH' || key === 'h') {
                    if (g.phase === 'playing' && !g.paused) {
                        this.clearInput();
                        g.paused = true;
                        this.syncPanels();
                    }
                    return;
                }
                if (code === 'KeyM' || key === 'm') {
                    if (SR.SFX) {
                        SR.SFX.muted = !SR.SFX.muted;
                        g.setBanner(SR.SFX.muted ? '音效已静音（M）' : '音效已开启（M）', 1.2);
                    }
                    return;
                }
                if (g.paused) {
                    if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') togglePause();
                    return;
                }
                if (code === 'KeyC' || key === 'c') { this.togglePanel(); return; }
                if (code === 'KeyE' || key === 'e') {
                    if (g.phase === 'playing') { this.clearInput(); g.openPendingChoice(); }
                    return;
                }
                if (code === 'Tab') {
                    if (g.attackMode === 'melee' && g.phase === 'playing') g.toggleAutoAttack();
                    return;
                }
                if (code === 'KeyF' || key === 'f') {
                    if (g.phase === 'playing') g.toggleAttackMode();
                    return;
                }
                const digit = /^Digit([1-4])$/.exec(code) || /^Numpad([1-4])$/.exec(code);
                const n = digit ? Number(digit[1]) : (/^[1-4]$/.test(key) ? Number(key) : 0);
                if (n) {
                    if (g.phase === 'upgrade' && n <= 3) { g.chooseUpgrade(n - 1); return; }
                    if (g.phase === 'element') { g.chooseElement(n - 1); return; }
                    if (g.phase === 'fusion') { g.chooseFusion(n - 1); return; }
                    if (g.phase === 'portal' && n <= 2) { g.choosePortal(n - 1); return; }
                }
                if (g.phase === 'upgrade' && (code === 'KeyR' || key === 'r')) {
                    g.refreshUpgrades();
                    this.lastPhase = '';
                    this.syncPanels();
                    return;
                }
                if (g.phase === 'boss_clear' || g.phase === 'victory_choice') {
                    if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') {
                        if (g.phase === 'boss_clear') g.nextStage();
                        else g.continueEndless();
                        return;
                    }
                }
                if (g.phase === 'result' && (code === 'KeyR' || key === 'r')) {
                    this.startGame(g.seedText, this.selectedChar, this.selectedTheme, this.selectedMode);
                    return;
                }
                keyState(e, true);
            };
            window.addEventListener('keydown', onKeyDown, true);
            window.addEventListener('keyup', (e) => keyState(e, false), true);
            window.addEventListener('blur', () => this.clearInput());

            const canvas = $('canvas');
            const updateAim = (e) => {
                if (!this.game) return;
                this.game.input.aim = this.canvasToWorld(e);
            };
            canvas.addEventListener('pointermove', (e) => {
                updateAim(e);
                if (this.game && this.game.input.pointerDown &&
                    this.game.manualMeleeMode() && this.game.phase === 'playing') {
                    this.game.manualAttack();
                }
            });
            canvas.addEventListener('pointerdown', (e) => {
                if (!this.game) return;
                canvas.focus();
                updateAim(e);
                if (this.game.phase === 'playing') {
                    this.game.input.pointerDown = true;
                    if (canvas.setPointerCapture) {
                        try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* 合成事件无活动指针 */ }
                    }
                    if (this.game.manualMeleeMode()) this.game.manualAttack();
                } else if (this.game.phase === 'portal') {
                    const point = this.game.input.aim;
                    for (let i = 0; i < this.game.portals.length; ++i) {
                        const portal = this.game.portals[i];
                        if (Math.hypot(point.x - portal.x, point.y - portal.y) <= portal.radius + 24) {
                            this.game.choosePortal(i);
                            return;
                        }
                    }
                }
            });
            const stopPointer = () => { if (this.game) this.game.input.pointerDown = false; };
            canvas.addEventListener('pointerup', stopPointer);
            canvas.addEventListener('pointercancel', stopPointer);
            canvas.addEventListener('pointerleave', stopPointer);
            canvas.addEventListener('contextmenu', (e) => e.preventDefault());

            $('pendingBtn').addEventListener('click', () => {
                if (this.game) this.game.openPendingChoice();
            });
            $('panelBtn').addEventListener('click', () => this.togglePanel());
            $('closePanelBtn').addEventListener('click', () => this.togglePanel());
            $('modeBtn').addEventListener('click', () => this.game && this.game.toggleAttackMode());
            $('autoBtn').addEventListener('click', () => {
                if (this.game && this.game.attackMode === 'melee') this.game.toggleAutoAttack();
            });
            $('pauseBtn').addEventListener('click', () => {
                if (!this.game || this.game.phase !== 'playing') return;
                this.game.paused = !this.game.paused;
                this.syncPanels();
            });
            $('resumeBtn').addEventListener('click', () => {
                if (!this.game) return;
                this.game.paused = false;
                this.syncPanels();
            });
            $('saveExitBtn').addEventListener('click', () => {
                if (!this.game) return;
                if (SR.Game.saveSnapshot(this.game)) {
                    this.game = null;
                    this.showScreen('menu');
                    SR.SFX && SR.SFX.setMusicMode && SR.SFX.setMusicMode('menu');
                    this.refreshContinueBtn();
                } else {
                    this.game.setBanner('保存失败：浏览器不允许本地存储', 1.8);
                }
            });
            $('abandonBtn').addEventListener('click', () => {
                if (!this.game) return;
                this.game.statsRuntime.causeOfDeath = '主动放弃';
                this.game.finishRun(false);
            });
            $('refreshBtn').addEventListener('click', () => {
                if (!this.game) return;
                this.game.refreshUpgrades();
                this.lastPhase = '';
                this.syncPanels();
            });
            $('stageEndBtn').addEventListener('click', () => this.game && this.game.finishRun(true));
            $('stageNextBtn').addEventListener('click', () => {
                if (this.game && this.game.phase === 'boss_clear') this.game.nextStage();
            });
            $('endRunBtn').addEventListener('click', () => this.game && this.game.finishRun(true));
            $('endlessBtn').addEventListener('click', () => this.game && this.game.continueEndless());
        }

        bindTouchControls() {
            const stick = $('joystick');
            const knob = $('joyKnob');
            let activeId = null;
            const center = { x: 0, y: 0 };
            const maxR = 42;
            const apply = (dx, dy) => {
                const len = Math.hypot(dx, dy);
                const r = Math.min(maxR, len);
                const ratio = len ? r / len : 0;
                knob.style.transform = 'translate(' + (dx * ratio) + 'px,' + (dy * ratio) + 'px)';
                const g = this.game;
                if (g && g.input) {
                    const mag = Math.min(1, len / maxR);
                    const rotated = document.body.classList.contains('landscape-mode');
                    // 软件横屏下把手指的屏幕方向换算为世界方向，保证推哪边角色往哪边走
                    g.input.stickX = len > 6 ? (rotated ? dy / len : dx / len) * mag : 0;
                    g.input.stickY = len > 6 ? (rotated ? -dx / len : dy / len) * mag : 0;
                }
            };
            const end = (e) => {
                if (activeId !== null && e.pointerId !== activeId) return;
                activeId = null;
                stick.classList.remove('active');
                apply(0, 0);
            };
            stick.addEventListener('pointerdown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = stick.getBoundingClientRect();
                center.x = rect.left + rect.width / 2;
                center.y = rect.top + rect.height / 2;
                activeId = e.pointerId;
                stick.classList.add('active');
                try { stick.setPointerCapture(e.pointerId); } catch (_) {}
                apply(e.clientX - center.x, e.clientY - center.y);
            });
            stick.addEventListener('pointermove', (e) => {
                if (activeId === null || e.pointerId !== activeId) return;
                e.preventDefault();
                apply(e.clientX - center.x, e.clientY - center.y);
            });
            stick.addEventListener('pointerup', end);
            stick.addEventListener('pointercancel', end);
            stick.addEventListener('lostpointercapture', end);

            const bind = (id, fn) => $(id).addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                fn();
            });
            bind('fullscreenBtn', () => this.toggleFullscreen());
            bind('touchDashBtn', () => {
                if (this.game && this.game.phase === 'playing' && !this.game.paused) {
                    this.game.input.dash = true;
                }
            });
            bind('touchModeBtn', () => {
                if (this.game && this.game.phase === 'playing') this.game.toggleAttackMode();
            });
            bind('touchAutoBtn', () => {
                if (this.game && this.game.phase === 'playing' && this.game.attackMode === 'melee') {
                    this.game.toggleAutoAttack();
                }
            });
            bind('touchPanelBtn', () => this.togglePanel());
            bind('touchPauseBtn', () => {
                const g = this.game;
                if (!g || (g.phase !== 'playing' && !g.paused)) return;
                g.paused = !g.paused;
                if (g.paused) this.clearInput();
                this.syncPanels();
            });
        }

        togglePanel() {
            this.panelOpen = !this.panelOpen;
            $('game').querySelector('.game-layout').classList.toggle('panel-collapsed', !this.panelOpen);
            this.syncViewport();
        }

        canvasToWorld(e) {
            const canvas = $('canvas');
            if (!canvas || !this.game) return { x: 0, y: 0 };
            const rect = canvas.getBoundingClientRect();
            if (!rect.width || !rect.height) return { x: this.game.player.x, y: this.game.player.y };
            const vp = SR.viewport();
            let fx, fy;
            if (document.body.classList.contains('landscape-mode')) {
                // 画面顺时针旋转 90°：屏幕 x 对应世界 y 反向，屏幕 y 对应世界 x
                fx = (e.clientY - rect.top) / rect.height;
                fy = (rect.right - e.clientX) / rect.width;
            } else {
                fx = (e.clientX - rect.left) / rect.width;
                fy = (e.clientY - rect.top) / rect.height;
            }
            const cam = SR.cameraFor(this.game, vp);
            return { x: fx * vp.w + cam.x, y: fy * vp.h + cam.y };
        }

        syncPanels() {
            const g = this.game;
            ['upgradePanel', 'elementPanel', 'fusionPanel', 'stageClearPanel', 'victoryPanel', 'pausePanel']
                .forEach(function (id) { $(id).classList.add('hidden'); });
            if (!g) return;
            if (g.phase === 'upgrade') this.renderUpgradePanel(g);
            else if (g.phase === 'element') this.renderElementPanel(g);
            else if (g.phase === 'fusion') this.renderFusionPanel(g);
            else if (g.phase === 'boss_clear') this.renderStageClearPanel(g);
            else if (g.phase === 'victory_choice') $('victoryPanel').classList.remove('hidden');
            else if (g.phase === 'result') { this.showScreen('result'); this.renderResult(g); }
            else if (g.paused) $('pausePanel').classList.remove('hidden');
        }

        renderUpgradePanel(g) {
            const eyebrow = g.upgradeContext === 'quest' ? 'QUEST REWARD · 额外抽卡'
                : 'LEVEL UP · 属性卡三选一';
            $('upgradeEyebrow').textContent = eyebrow;
            const wrap = $('upgradeCards');
            wrap.innerHTML = '';
            g.upgradeChoices.forEach((card, i) => {
                const btn = document.createElement('button');
                btn.className = 'upgrade-card tier-' + card.tier.id;
                const isSignature = card.kind === 'signature';
                btn.innerHTML =
                    '<span class="uc-key">' + (i + 1) + '</span>' +
                    '<div class="uc-top"><span class="chip uc-tier">' +
                    (isSignature ? '角色特色' : card.tier.name) + '</span>' +
                    '<span class="chip">' + Math.round(card.inc * 100) + '% 增幅</span></div>' +
                    '<div class="uc-name">' + (card.icon ? card.icon + ' ' : '') + card.statName + '</div>' +
                    '<div class="uc-delta">' + (isSignature ? '流派互斥 · 二选一'
                        : SR.formatStatDelta(card.statKey, card.delta)) + '</div>' +
                    '<div class="uc-desc">' + card.desc + '</div>' +
                    '<div class="uc-range">' + (isSignature
                        ? '选定后另一分支本局不再刷新'
                        : SR.formatStat(card.statKey, card.before) +
                          ' → <b>' + SR.formatStat(card.statKey, card.after) + '</b>') + '</div>';
                btn.addEventListener('click', () => g.chooseUpgrade(i));
                wrap.appendChild(btn);
            });
            $('refreshBtn').disabled = g.refreshLeft <= 0;
            $('refreshBtn').textContent = g.refreshLeft > 0
                ? '刷新选项（剩余 ' + g.refreshLeft + ' 次）' : '本局刷新次数已用完';
            $('upgradePanel').classList.remove('hidden');
        }

        renderElementPanel(g) {
            const wrap = $('elementCards');
            wrap.innerHTML = '';
            g.elementChoices.forEach((el, i) => {
                const btn = document.createElement('button');
                btn.className = 'choice-card';
                btn.style.setProperty('--tier', C.elements.colors[el.id]);
                btn.style.setProperty('--tierGlow', C.elements.colors[el.id] + '55');
                btn.innerHTML =
                    '<span class="uc-key">' + (i + 1) + '</span>' +
                    '<div class="el-emblem" style="--el:' + C.elements.colors[el.id] + '">' + el.icon + '</div>' +
                    '<div class="uc-name">' + el.name + '</div>' +
                    '<div class="uc-stat">附加状态：' + el.status + '</div>' +
                    '<div class="uc-desc">' + el.desc + '</div>';
                btn.addEventListener('click', () => g.chooseElement(i));
                wrap.appendChild(btn);
            });
            $('elementPanel').classList.remove('hidden');
        }

        renderFusionPanel(g) {
            const wrap = $('fusionCards');
            wrap.innerHTML = '';
            g.fusionChoices.forEach((f, i) => {
                const btn = document.createElement('button');
                btn.className = 'choice-card';
                btn.style.setProperty('--tier', f.color);
                btn.style.setProperty('--tierGlow', f.color + '55');
                btn.innerHTML =
                    '<span class="uc-key">' + (i + 1) + '</span>' +
                    '<div class="choice-icon">' + f.icon + '</div>' +
                    '<div class="uc-name">' + f.name + '</div>' +
                    '<div class="uc-desc">' + f.desc + '</div>';
                btn.addEventListener('click', () => g.chooseFusion(i));
                wrap.appendChild(btn);
            });
            $('fusionPanel').classList.remove('hidden');
        }

        renderStageClearPanel(g) {
            const nextStage = g.stageIndex + 2;
            $('stageClearEyebrow').textContent = 'BOSS DEFEATED · 第 ' + g.clearedBosses + '/' +
                C.progression.stages + ' 首领';
            $('stageClearTitle').textContent = '第 ' + (g.stageIndex + 1) + ' 关首领已击败';
            $('stageClearDesc').textContent = '击败首领「' + (g.statsRuntime.bossType || '未知') +
                '」。可就此结束结算，或保留角色与怪物的全部属性进入第 ' + nextStage + ' 关（难度 ×' +
                C.progression.stageDifficulty[Math.min(nextStage - 1, C.progression.stages - 1)].toFixed(2) +
                '，首领战斗耗时不计入下一次首领倒计时）。';
            $('stageNextBtn').textContent = '进入第 ' + nextStage + ' 关 →';
            $('stageClearPanel').classList.remove('hidden');
        }

        renderResult(g) {
            const r = g.resultSummary();
            $('resultEyebrow').textContent = r.cleared ? 'VICTORY · RUN COMPLETE' : 'RUN OVER · FULL RESET';
            $('resultTitle').textContent = r.cleared ? '通关结算' : '本局阵亡 · 完全归零';
            $('resultSub').textContent = r.causeOfDeath + ' ｜ ' + r.character + ' · ' + r.theme + ' ｜ 种子 #' + r.seed;

            const tiles = [
                ['存活时间', formatTime(r.time), ''],
                ['击败敌人', r.kills, ''],
                ['等级 / 技能等级', 'Lv.' + r.level + ' / Lv.' + r.spellLevel, ''],
                ['DPS', r.dps.toFixed(1), ''],
                ['总输出', r.damageDealt, ''],
                ['总承伤', r.damageTaken, r.damageTaken > 0 ? 'bad' : ''],
                ['最近 5 秒最高承伤源', r.topRecentSource, 'bad'],
                ['任务完成', r.questsCompleted, 'good'],
                ['元素反应 / 冲突', (Object.values(r.reactions).reduce(function (a, b) { return a + b; }, 0)) + ' / ' + r.conflicts, ''],
                ['最高反应连击', r.maxReactionCombo, r.maxReactionCombo >= 3 ? 'good' : ''],
                ['击败首领 / 登场', r.clearedBosses + ' / ' + r.usedBosses, ''],
                ['最近首领', r.bossType || '未抵达', ''],
                ['单法术契约', r.contract ? '已解锁' : '未解锁', r.contract ? 'good' : ''],
                ['无尽层数', r.endlessFloors, ''],
            ];
            $('resultStats').innerHTML = tiles.map(function (t) {
                return '<div class="stat-tile"><div class="stat-label">' + t[0] + '</div>' +
                    '<div class="stat-value ' + t[2] + '">' + t[1] + '</div></div>';
            }).join('');

            const maxVal = Math.max(1, ...r.sources.map(function (s) { return s.value; }));
            $('resultSources').innerHTML = r.sources.length
                ? r.sources.map(function (s) {
                    return '<div class="source-row"><span class="source-name">' + escapeHtml(s.name) + '</span>' +
                        '<div class="source-track"><div class="source-fill" style="width:' +
                        (s.value / maxVal * 100) + '%"></div></div>' +
                        '<span class="source-num">' + s.value + '</span></div>';
                }).join('') : '<p class="panel-desc">本局未记录输出与承伤来源。</p>';

            const elText = r.elements.map(function (id) {
                return SR.ELEMENTS[id].icon + ' ' + SR.ELEMENTS[id].name;
            }).join(' · ') || '未选择（' + C.elements.choiceLevels.join(' / ') + ' 级可选）';
            const fusText = r.fusions.map(function (id) {
                const f = SR.fusionFor(id);
                return f ? f.icon + ' ' + f.name : id;
            }).join(' · ') || '未融合（' + C.fusion.levels.join(' / ') + ' 级可选）';
            const tierCount = {};
            for (const card of r.cards) tierCount[card.tier.name] = (tierCount[card.tier.name] || 0) + 1;
            $('resultBuild').innerHTML =
                '<div>最终基础伤害 <b>' + SR.formatStat('baseDamage', r.stats.baseDamage) +
                '</b> · 技能伤害 <b>' + SR.formatStat('skillDamage', r.stats.skillDamage) +
                '</b> · 暴击率 <b>' + SR.formatStat('critRate', r.stats.critRate) +
                '</b> · 暴击伤害 <b>' + SR.formatStat('critDamage', r.stats.critDamage) + '</b></div>' +
                '<div>元素：<b>' + elText + '</b></div>' +
                '<div>融合：<b>' + fusText + '</b></div>' +
                '<div>属性卡：' + Object.keys(tierCount).map(function (k) { return k + ' ×' + tierCount[k]; }).join(' · ') + '</div>' +
                '<div>遗物：' + (r.relics.map(function (x) { return x.icon + ' ' + x.name; }).join('、') || '无') + '</div>' +
                '<div>专属流派：<b>' + (function () {
                    if (!r.signatureChoice) return '未选择';
                    for (const key of Object.keys(C.signatureCards)) {
                        const s = C.signatureCards[key].find(function (x) { return x.id === r.signatureChoice; });
                        if (s) return s.icon + ' ' + s.name;
                    }
                    return r.signatureChoice;
                })() + '</b></div>' +
                '<div>单法术契约：<b>' + (r.contract ? '已解锁' : '未解锁') + '</b> · 种子：<b>' + r.seed + '</b></div>';
            $('restartSeed').value = r.seed;
        }

        syncHUD() {
            const g = this.game;
            if (!g) return;
            const p = g.player;
            $('hudCharIcon').textContent = g.character.icon;
            $('hudCharIcon').style.background = g.character.color;
            $('hudCharName').textContent = g.character.name + ' · ' + g.character.title;
            $('hudLevel').textContent = 'Lv.' + p.level + ' · ' + g.theme.name;
            $('hudTimer').textContent = formatTime(g.runTime);
            $('hpFill').style.width = clamp(p.hp / p.maxHp * 100, 0, 100) + '%';
            $('hpText').textContent = Math.ceil(p.hp) + ' / ' + p.maxHp + ' HP';
            $('xpFill').style.width = clamp(p.xp / p.nextXp * 100, 0, 100) + '%';
            $('xpText').textContent = Math.floor(p.xp) + ' / ' + p.nextXp + ' XP';

            const cyclePrefix = g.endlessCycle > 0 ? '无尽第 ' + g.endlessCycle + ' 轮 · ' : '';
            $('hudFloor').textContent = cyclePrefix + '第 ' + (g.stageIndex + 1) + '/' +
                C.progression.stages + ' 关 · ' + g.map.name +
                '（难度 ×' + g.mapDifficulty().toFixed(2) + '）';
            let stageText = '';
            let stageColor = '#6fb8ff';
            if (g.boss) {
                stageText = '♛ 首领战 · ' + g.boss.template.name + ' · 战斗计时 ' + formatTime(g.bossTime) +
                    '（不计入首领倒计时）';
                stageColor = '#ff5d73';
            } else {
                stageText = '⚔ 第 ' + g.wave + ' 波怪潮（' +
                    Math.min(g.waveSpawned, g.waveTarget) + '/' + g.waveTarget +
                    '） · 下一首领 ' + g.bossCountdownText();
            }
            $('hudRoomType').textContent = stageText;
            $('hudRoomType').style.color = stageColor;

            const questEl = $('hudQuest');
            if (g.quest && !g.quest.done) {
                const q = g.quest;
                questEl.textContent = '📜 ' + q.def.name + ' · ' + q.def.goal + '（' + q.progress +
                    '/' + (q.def.target || q.def.duration) + '）';
                questEl.classList.remove('hidden');
            } else questEl.classList.add('hidden');

            const weapon = C.weapons[g.weaponForMode()];
            $('hudWeapon').textContent = weapon.icon + ' ' + weapon.name + ' Lv.' + g.spellLevel;
            $('hudSeed').textContent = '#' + g.seedText;
            const tags = [];
            tags.push('<span class="tag-chip">' + (g.attackMode === 'melee' ? '近战武器' : '远程法术') + '</span>');
            for (const id of g.elements) {
                const el = SR.ELEMENTS[id];
                tags.push('<span class="tag-chip el"><i class="el-dot" style="background:' +
                    C.elements.colors[id] + '"></i>' + el.name + '</span>');
            }
            for (const id of g.fusions) {
                const f = SR.fusionFor(id);
                if (f) tags.push('<span class="tag-chip fusion">' + f.icon + ' ' + f.name + '</span>');
            }
            if (g.contract) tags.push('<span class="tag-chip fusion">✦ 单法术契约</span>');
            if (g.stats.magnet > 0) {
                tags.push('<span class="tag-chip el">🧲 磁铁 ' + Math.ceil(g.stats.magnet) + 's</span>');
            }
            $('hudBuildTags').innerHTML = tags.join('');
            $('modeBtn').textContent = '切换 ' + (g.attackMode === 'melee' ? '远程 F' : '近战 F');
            const autoBtn = $('autoBtn');
            if (g.attackMode === 'melee') {
                autoBtn.classList.remove('hidden');
                autoBtn.textContent = g.autoAttack ? '自动攻击：开 Tab' : '自动攻击：关 Tab';
            } else autoBtn.classList.add('hidden');

            if (this.mobileUI) {
                const tAuto = $('touchAutoBtn');
                if (g.attackMode === 'melee') {
                    tAuto.classList.remove('hidden');
                    tAuto.classList.toggle('off', !g.autoAttack);
                    tAuto.innerHTML = (g.autoAttack ? '🔁' : '✋') + '<small>自动</small>';
                } else tAuto.classList.add('hidden');
                $('touchModeBtn').innerHTML = (g.attackMode === 'melee' ? '✧' : '⚔') + '<small>切换</small>';
            }

            const bossHud = $('bossHud');
            if (g.boss) {
                const b = g.boss;
                const t = b.template;
                bossHud.classList.remove('hidden');
                $('bossName').textContent = '♛ 首领 ' + (g.clearedBosses + 1) + '/' +
                    C.progression.stages + ' · ' + t.name;
                $('bossPhase').textContent = '阶段 ' + b.phase;
                const enrageAt = C.boss.enrageTime;
                const enrageEl = $('bossEnrage');
                if (b.enraged) { enrageEl.textContent = '已狂暴 · 攻速 ×' + C.boss.enrageAttackSpeedMult; }
                else { enrageEl.textContent = '狂暴 ' + Math.max(0, Math.ceil(enrageAt - g.bossTime)) + 's'; }
                enrageEl.classList.remove('hidden');
                $('bossHpFill').style.width = clamp(b.hp / b.maxHp * 100, 0, 100) + '%';
                $('bossHpText').textContent = Math.ceil(b.hp) + ' / ' + b.maxHp;
                const shieldWrap = $('bossShieldWrap');
                if (b.maxShield > 0) {
                    shieldWrap.classList.add('active');
                    $('bossShieldFill').style.width = clamp(b.shield / b.maxShield * 100, 0, 100) + '%';
                    $('bossShieldText').textContent = '护盾 ' + Math.ceil(b.shield) + ' / ' + b.maxShield +
                        (b.brokenTimer > 0 ? ' · 易伤 ' + Math.ceil(b.brokenTimer) + 's' : '');
                } else shieldWrap.classList.remove('active');
                const patternNames = { ring: '环形弹幕', spiral: '螺旋弹幕', homing: '追踪弹',
                    charge: '蓄力冲撞', summon: '召唤援军', shockwave: '扩散震波',
                    beam: '扫射射线', shield: '护盾加固' };
                const telegraphEl = $('bossTelegraph');
                if (b.telegraph) {
                    const name = patternNames[b.telegraph.pattern] || b.telegraph.pattern;
                    telegraphEl.classList.remove('hidden');
                    $('bossTelegraphName').textContent = '⚠ 预警：' + name + ' · ' +
                        Math.max(0, b.telegraph.timer).toFixed(2) + 's';
                    $('bossTelegraphFill').style.width =
                        clamp((1 - b.telegraph.timer / b.telegraph.max) * 100, 0, 100) + '%';
                    $('bossMechanic').textContent = t.mechanic +
                        ' ｜ 招式预警：' + name + '（预警期无伤）';
                } else {
                    telegraphEl.classList.add('hidden');
                    $('bossMechanic').textContent = t.mechanic +
                        (b.pattern ? ' ｜ 当前招式：' + (patternNames[b.pattern] || b.pattern) : '') +
                        ' ｜ 首领战计时暂停';
                }
            } else {
                bossHud.classList.add('hidden');
                $('bossTelegraph').classList.add('hidden');
            }

            const comboHud = $('comboHud');
            if (g.reactionCombo > 0 && g.reactionComboTimer > 0) {
                comboHud.classList.remove('hidden');
                $('comboCount').textContent = '×' + g.reactionCombo;
                $('comboFill').style.width =
                    clamp(g.reactionComboTimer / C.elements.comboWindow * 100, 0, 100) + '%';
            } else comboHud.classList.add('hidden');

            const curseHud = $('curseHud');
            if (g.curseWavesLeft > 0) {
                curseHud.classList.remove('hidden');
                curseHud.textContent = '诅咒：接下来 ' + g.curseWavesLeft + ' 波怪潮 +' +
                    Math.round((g.curseWaveMult - 1) * 100) + '%';
            } else curseHud.classList.add('hidden');

            const banner = $('banner');
            if (g.banner) { banner.textContent = g.banner.text; banner.classList.remove('hidden'); }
            else banner.classList.add('hidden');
            const toast = $('eventToast');
            if (g.notice) { toast.textContent = g.notice; toast.classList.remove('hidden'); }
            else toast.classList.add('hidden');

            const pendingEl = $('pendingBtn');
            if (g.phase === 'playing' && g.pendingChoices.length) {
                const label = { upgrade: '升级抽卡', element: '元素铭刻', fusion: '元素融合' };
                const next = g.pendingChoices[0];
                $('pendingTitle').textContent = label[next.type] || '属性卡';
                $('pendingSub').textContent = '点击领取 · 待选 ' + g.pendingChoices.length + ' 项';
                pendingEl.classList.remove('hidden');
            } else pendingEl.classList.add('hidden');

            $('bottomInfo').textContent = g.phase === 'boss_clear' ? '首领击败 · 结束或进入下一关'
                : g.phase === 'victory_choice' ? '三首领全胜 · 无尽或结算'
                : g.phase === 'upgrade' ? '选择属性卡'
                : g.phase === 'element' ? '选择元素'
                : g.phase === 'fusion' ? '选择元素融合'
                : (g.pendingChoices.length ? '待领 ' + g.pendingChoices.length + ' 项选择 · ' : '') +
                  '敌人 ' + g.enemies.length + '/' + C.spawn.maxOnScreen +
                  (g.stats.magnet > 0 ? ' · 🧲 磁铁 ' + Math.ceil(g.stats.magnet) + 's' : '') +
                  (g.reactionCombo > 0 ? ' · 元素连击 ×' + g.reactionCombo : '') +
                  (g.curseWavesLeft > 0 ? ' · 诅咒 ' + g.curseWavesLeft + ' 波' : '') +
                  (g.surge ? ' · 怪潮 ' + Math.ceil(g.surge.left) + 's' : '');

            this.syncStatPanel(g);
        }

        syncStatPanel(g) {
            const p = g.player;
            const s = g.stats;
            $('statHeader').innerHTML =
                '<span class="char-icon" style="background:' + g.character.color + '">' + g.character.icon + '</span>' +
                '<div><b>' + g.character.name + '</b> · ' + g.character.title + '<br>' +
                '<span style="color:#6b628a">Lv.' + p.level + ' · ' + p.hp.toFixed(0) + '/' + p.maxHp + ' HP</span></div>';

            const cardDeltas = {};
            for (const c of g.cards) {
                if (c.statKey) cardDeltas[c.statKey] = (cardDeltas[c.statKey] || 0) + c.delta;
            }
            $('statList').innerHTML = C.cards.statKeys.map(function (key) {
                const meta = C.statMeta[key];
                const delta = cardDeltas[key]
                    ? '<span class="sdelta">' + SR.formatStatDelta(key, cardDeltas[key]) + '</span>' : '';
                return '<div class="stat-row"><span class="sname">' + meta.name + '</span>' +
                    '<span class="sval">' + SR.formatStat(key, s[key]) + '</span>' + delta + '</div>';
            }).join('');

            const normal = SR.normalDamageOf(s);
            const crit = SR.critDamageOf(s);
            const interval = g.attackInterval();
            const dpsApprox = (normal * (1 - s.critRate) + crit * s.critRate) / Math.max(0.05, interval);
            const w = C.weapons[g.weaponForMode()];
            $('damageCalc').innerHTML =
                '<div class="calc-row"><span>常规伤害</span><b>' + Math.round(normal) + '</b></div>' +
                '<div class="calc-row"><span>暴击伤害</span><b>' + Math.round(crit) + '</b></div>' +
                '<div class="calc-row"><span>自动攻击间隔</span><b>' + interval.toFixed(2) + 's</b></div>' +
                '<div class="calc-row"><span>理论 DPS</span><b>' + Math.round(dpsApprox) + '</b></div>' +
                '<div class="calc-row"><span>护甲 / 减伤</span><b>' + (g.character.armor || 0) + ' / ' +
                Math.round((g.character.damageReduction || 0) * 100) + '%</b></div>' +
                '<div class="calc-row"><span>吸血剩余额度</span><b>' + g.lifestealBudget.toFixed(1) + ' HP</b></div>' +
                '<div class="calc-row"><span>回血上限</span><b>' +
                Math.round(C.stats.regenCapRatio * 100) + '% 生命</b></div>' +
                '<div class="formula">常规 = (技能×0.75 + 基础×50%) × ' + C.stats.damageScale +
                '<br>暴击 = 常规 × 暴击伤害倍率<br>吸血单次 ≤5%、全局累计 ≤20% 最大生命</div>';

            const elementBadges = g.elements.length
                ? g.elements.map(function (id) {
                    return '<span class="gold"><i class="el-dot" style="background:' +
                        C.elements.colors[id] + '"></i>' + C.elements.descriptions[id].name + '</span>';
                }).join('') : '<span>' + C.elements.choiceLevels.join(' / ') + ' 级可选（0/2）</span>';
            const fusionBadges = g.fusions.length
                ? g.fusions.map(function (id) {
                    const f = SR.fusionFor(id);
                    return '<span class="red">' + (f ? f.icon + ' ' + f.name : id) + '</span>';
                }).join('') : '<span>' + C.fusion.levels.join(' / ') + ' 级可选（0/2）</span>';
            const nextElement = C.elements.choiceLevels.find(function (lv) { return lv > p.level; });
            const contractText = g.contract ? '<span class="red">✦ 单法术契约已解锁</span>'
                : '<span>单法术契约：技能 Lv.' + g.spellLevel + '/' + C.contract.spellLevel + '</span>';
            $('buildProgress').innerHTML =
                '<div>' + w.icon + ' ' + w.name + ' Lv.' + g.spellLevel + '（' +
                (g.attackMode === 'melee' ? '近战' : '远程') + '）· 抽卡 ' + g.cards.length + ' 张</div>' +
                '<div class="badge-line">' + elementBadges + '</div>' +
                '<div class="badge-line">' + fusionBadges + '</div>' +
                '<div class="badge-line">' + contractText +
                (nextElement ? '<span>下次元素 Lv.' + nextElement + '</span>' : '') + '</div>' +
                '<div class="badge-line">' + (g.signatureChoice ? (function () {
                    for (const key of Object.keys(C.signatureCards)) {
                        const s = C.signatureCards[key].find(function (x) { return x.id === g.signatureChoice; });
                        if (s) return '<span class="red">✦ 流派：' + s.icon + ' ' + s.name + '</span>';
                    }
                    return '<span class="red">✦ ' + g.signatureChoice + '</span>';
                })() : '<span>待选角色专属流派（二选一互斥）</span>') + '</div>';

            const relicText = g.relics.length
                ? g.relics.map(function (r) { return r.icon + ' ' + r.name; }).join('、') : '暂无遗物（宝箱掉落）';
            const scrollText = g.scrolls.length
                ? g.scrolls.map(function (s) {
                    return s.def.icon + ' ' + s.def.name + ' ' + Math.ceil(s.timeLeft) + 's';
                }).join('、') : '暂无卷轴（临时 buff）';
            const questText = g.quest && !g.quest.done ? '📜 ' + g.quest.def.goal : '当前无进行中任务';
            $('bonusList').innerHTML =
                '<div>遗物：' + relicText + '</div>' +
                '<div>卷轴：' + scrollText + '</div>' +
                '<div>任务：' + questText + '</div>' +
                '<div>经验拾取：默认贴近 ' + C.player.pickupRadius + 'px 拾取 · 磁铁卡激活 ' +
                C.stats.magnetDuration + ' 秒全屏吸附</div>';
        }
    }

    SR.App = App;
})(window.SR);
