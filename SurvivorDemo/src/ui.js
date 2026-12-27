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
            this.selectedMutation = 'standard'; // 标准（无变异）
            this.game = null;
            this.renderer = new SR.Renderer($('canvas'));
            this.lastPhase = '';
            this.mobileUI = this.detectMobileUI();
            this.pseudoFullscreen = false;
            this.landscapeMode = false;
            this.landscapeRequested = false;
            if (this.mobileUI) document.body.classList.add('mobile-ui');
            this.panelOpen = !this.mobileUI;
            this.metaTab = 'codex';
            this.metaCodexCat = 'boss';
            this.clearMetaArmed = false;
            this.toastLocked = false;
            this.shareCanvas = null;
            this.lastBuildTagsHtml = null;
            SR.Platform && SR.Platform.init && SR.Platform.init();
            SR.Platform && SR.Platform.onAchievement && SR.Platform.onAchievement((id) => {
                const def = SR.Meta && SR.Meta.ACHIEVEMENTS.find(function (a) { return a.id === id; });
                if (!def) return;
                const el = $('eventToast');
                el.textContent = '🏆 成就解锁：' + def.name + '（' + def.desc + '）';
                el.classList.remove('hidden');
                this.toastLocked = true;
                clearTimeout(this._achToastTimer);
                this._achToastTimer = setTimeout(() => {
                    this.toastLocked = false;
                    if (!(this.game && this.game.notice)) el.classList.add('hidden');
                }, 3200);
            });
            this.buildMenu();
            this.bindMenu();
            this.refreshContinueBtn();
            this.bindGameControls();
            this.bindTouchControls();
            this.bindHudGesture();
            this.showScreen('menu');
            this.refreshDailyHint();
            SR.SFX && SR.SFX.setMusicMode && SR.SFX.setMusicMode('menu');
            this.syncViewport();
            window.addEventListener('resize', () => this.syncViewport());
            window.addEventListener('orientationchange', () => {
                setTimeout(() => {
                    if (this.mobileUI && window.innerWidth > window.innerHeight &&
                        !this.landscapeMode && !this.pseudoFullscreen) {
                        this.enablePseudoFullscreen();
                    } else this.syncViewport();
                }, 250);
            });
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

        /* 一键切换横屏：先试原生全屏 + 锁横屏；只要仍是竖屏，无论原生全屏是否成功都软件旋转 */
        toggleFullscreen() {
            const active = document.fullscreenElement || this.pseudoFullscreen || this.landscapeMode;
            if (active) {
                this.exitFullscreen();
                return;
            }
            this.landscapeRequested = true;
            this.setHudCollapsed(false);
            const el = document.documentElement;
            const req = el.requestFullscreen || el.webkitRequestFullscreen;
            const ensureLandscape = () => {
                if (!this.landscapeRequested) return;
                this.fallbackLandscape();
            };
            if (req) {
                try {
                    const p = req.call(el);
                    if (p && p.then) {
                        p.then(() => {
                            if (!this.landscapeRequested) return;
                            const lock = this.lockLandscape();
                            if (lock && lock.catch) lock.catch(ensureLandscape);
                            setTimeout(() => {
                                if (this.landscapeRequested) ensureLandscape();
                            }, 360);
                        }).catch(ensureLandscape);
                    } else {
                        this.lockLandscape();
                        setTimeout(() => {
                            if (this.landscapeRequested) ensureLandscape();
                        }, 360);
                    }
                } catch (_) {
                    ensureLandscape();
                }
                // 微信 / QQ WebView 常静默忽略 requestFullscreen，超时后强制回退
                setTimeout(() => {
                    if (this.landscapeRequested) ensureLandscape();
                }, 500);
            } else {
                // iOS Safari / 多数内嵌浏览器无元素全屏：立即软件旋转
                ensureLandscape();
            }
        }

        lockLandscape() {
            const lock = screen.orientation && screen.orientation.lock;
            if (!lock) return null;
            try {
                return lock.call(screen.orientation, 'landscape') || null;
            } catch (_) { return null; }
        }

        /* 横屏落地：物理已横屏就原生铺满，仍是竖屏则把整个游戏画面旋转 90° 模拟横屏 */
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
            this.setHudCollapsed(false);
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
            const kit = C.characterKits[this.selectedChar] || {};
            C.attackFormOrder.forEach((id) => {
                const form = C.attackForms[id];
                const w = C.weapons[kit[id]];
                const btn = document.createElement('button');
                btn.className = 'pick-card' + (id === this.selectedMode ? ' selected' : '');
                btn.style.setProperty('--accent', form.color);
                btn.innerHTML =
                    '<div class="pick-head"><div class="pick-icon">' + (w ? w.icon : form.icon) + '</div>' +
                    '<div><div class="pick-name">' + form.name + '</div>' +
                    '<div class="pick-title">' + (w ? w.name : '') + '</div></div></div>' +
                    '<p class="pick-desc">' + (w ? w.desc : form.desc) + '（F 可随时切换三形态）</p>';
                btn.addEventListener('click', () => {
                    this.selectedMode = id;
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
                    '<div class="pick-title" style="margin-top:6px">' + th.feature + '</div>' +
                    '<div class="pick-title" style="margin-top:4px;color:' + th.accent + '">' +
                    ((C.terrain.themes[key] || {}).desc || '') + '</div>';
                btn.addEventListener('click', () => {
                    this.selectedTheme = key;
                    this.buildMenu();
                });
                themeWrap.appendChild(btn);
            });
            this.buildMutationCards();
        }

        buildMutationCards() {
            const wrap = $('mutationCards');
            if (!wrap) return;
            wrap.innerHTML = '';
            const isDaily = /^D-\d{8}$/.test(($('seedInput') || {}).value || '');
            const options = [{ id: 'standard', name: '标准', icon: '◈', desc: '无变异 · 原有手感' }]
                .concat([{ id: 'random', name: '随机变异', icon: '✧', desc: '独立派生 RNG 抽取一项' }])
                .concat(C.mutations);
            options.forEach((m) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                const selected = isDaily ? m.id === 'standard' : this.selectedMutation === m.id;
                btn.className = 'mutation-card' + (selected ? ' selected' : '') +
                    (isDaily && m.id !== 'standard' ? ' mutation-locked' : '');
                btn.setAttribute('data-mutation', m.id);
                btn.disabled = isDaily && m.id !== 'standard';
                btn.innerHTML = '<div class="mutation-head"><b>' + m.icon + ' ' + m.name + '</b></div>' +
                    '<small>' + m.desc + '</small>';
                wrap.appendChild(btn);
            });
            const hint = $('mutationHint');
            if (hint) {
                hint.textContent = isDaily
                    ? '当前为每日种子，强制标准模式（无变异）以保证每日成绩公平。'
                    : '默认「标准（无变异）」；随机变异使用独立派生 RNG，不改变同种子主随机序列；每日种子强制标准模式。';
            }
        }

        refreshDailyHint() {
            if (!SR.Meta) return;
            this.buildMutationCards();
            const key = SR.Meta.todayKey();
            const best = SR.Meta.getDailyBest(key);
            $('dailyHint').textContent = best
                ? ' 今日 ' + key + ' 最佳：' + formatTime(best.bestTime) + ' · Lv.' + best.bestLevel +
                  ' · 击杀 ' + best.maxKills + (best.cleared ? ' · 已通关' : '')
                : ' 今日 ' + key + ' 尚无记录';
        }

        refreshContinueBtn() {
            const snap = SR.Platform ? SR.Platform.loadSnapshot() : null;
            $('continueBtn').classList.toggle('hidden', !snap);
            $('startBtn').innerHTML = snap ? '开始新游戏 <span>→</span>' : '开始冒险 <span>→</span>';
        }

        openMetaPanel() {
            $('metaPanel').classList.remove('hidden');
            this.renderMetaPanel();
        }

        codexCatalog() {
            const affixDesc = {
                迅捷: '移速 ×1.4', 硬壳: '35% 最大生命护盾',
                分裂: '死亡分裂 2 只小史莱姆', 光环: '180px 内其他怪物移速 +20%',
            };
            return {
                boss: C.boss.roster.map(function (t) {
                    return { id: t.id, name: t.name, desc: t.mechanic };
                }),
                relic: C.bonuses.relics.map(function (r) {
                    return { id: r.id, name: r.icon + ' ' + r.name, desc: r.desc };
                }),
                element: Object.keys(C.elements.descriptions).map(function (k) {
                    return { id: k, name: SR.ELEMENTS[k].icon + ' ' + SR.ELEMENTS[k].name,
                        desc: SR.ELEMENTS[k].status + '：' + SR.ELEMENTS[k].desc };
                }),
                fusion: C.fusion.options.map(function (f) {
                    return { id: f.id, name: f.name, desc: f.desc };
                }),
                enemy: ['slime', 'archer', 'charger', 'mini'].map(function (k) {
                    return { id: k, name: C.enemies[k].name, desc: '基础怪物 · 生命 ' + C.enemies[k].hp };
                }),
                room: Object.keys(C.ROOM_TYPES).map(function (k) {
                    return { id: k, name: C.ROOM_TYPES[k].name, desc: C.ROOM_TYPES[k].desc };
                }),
                affix: C.enemies.affixes.map(function (k) {
                    return { id: k, name: k, desc: affixDesc[k] || '' };
                }),
            };
        }

        renderMetaPanel() {
            if (!SR.Meta) return;
            const d = SR.Meta.get();
            for (const btn of $('metaTabs').querySelectorAll('.meta-tab')) {
                btn.classList.toggle('active', btn.getAttribute('data-tab') === this.metaTab);
            }
            const body = $('metaBody');
            if (this.metaTab === 'codex') {
                const cat = this.metaCodexCat;
                const catalog = this.codexCatalog();
                const items = catalog[cat] || [];
                const seen = d.codex[cat] || [];
                const subtabs = SR.Meta.CODEX_CATEGORIES.map((c) => {
                    const n = (d.codex[c.key] || []).length;
                    return '<button class="meta-subtab' + (c.key === cat ? ' active' : '') +
                        '" data-cat="' + c.key + '" type="button">' + c.name + ' ' + n + '/' +
                        (catalog[c.key] || []).length + '</button>';
                }).join('');
                body.innerHTML = '<div class="meta-subtabs">' + subtabs + '</div>' +
                    '<div class="meta-progress">收集进度 ' + seen.length + '/' + items.length +
                    ' · 未解锁项显示 ???</div><div class="meta-grid">' +
                    items.map(function (it) {
                        const got = seen.indexOf(it.id) >= 0;
                        return '<div class="meta-item ' + (got ? 'unlocked' : 'locked') + '">' +
                            '<b>' + (got ? escapeHtml(it.name) : '???') + '</b>' +
                            (got ? escapeHtml(it.desc) : '尚未收录 · 局内遇见后解锁') + '</div>';
                    }).join('') + '</div>';
            } else if (this.metaTab === 'achievements') {
                const unlocked = d.achievements;
                body.innerHTML = '<div class="meta-progress">已解锁 ' + unlocked.length + '/' +
                    SR.Meta.ACHIEVEMENTS.length + ' · 全部成就零数值奖励</div>' +
                    SR.Meta.ACHIEVEMENTS.map(function (a) {
                        const got = unlocked.indexOf(a.id) >= 0;
                        return '<div class="meta-ach ' + (got ? 'done' : '') + '">' +
                            '<span class="meta-ach-icon">' + (got ? '🏆' : '🔒') + '</span>' +
                            '<span><b>' + (got ? escapeHtml(a.name) : '???') + '</b>' +
                            escapeHtml(got ? a.desc : '未达成成就') + '</span></div>';
                    }).join('');
            } else {
                const gb = d.globalBest, st = d.stats;
                const daily = SR.Meta.getDailyBest();
                const rows = C.characters.map((ch) => {
                    return '<tr><td>' + ch.icon + ' ' + ch.name + '</td>' +
                        C.dungeon.mapOrder.map(function (th) {
                            const b = d.best[ch.id] && d.best[ch.id][th];
                            return '<td>' + (b ? (b.cleared ? '★ ' : '') + formatTime(b.maxTime) +
                                ' · Lv.' + b.maxLevel : '—') + '</td>';
                        }).join('') + '</tr>';
                }).join('');
                body.innerHTML =
                    '<div class="meta-section-title">全局最佳</div>' +
                    '<div class="meta-grid">' +
                    '<div class="meta-item unlocked"><b>最高反应连击</b>×' + gb.maxReactionCombo + '</div>' +
                    '<div class="meta-item unlocked"><b>最高单局击杀</b>' + gb.maxKills + '</div>' +
                    '<div class="meta-item unlocked"><b>最快通关</b>' + (gb.fastestClear ? formatTime(gb.fastestClear) : '尚未通关') + '</div>' +
                    '</div>' +
                    '<div class="meta-section-title">累计统计（零数值影响）</div>' +
                    '<div class="meta-grid">' +
                    '<div class="meta-item"><b>总局数</b>' + st.totalRuns + '</div>' +
                    '<div class="meta-item"><b>累计击杀</b>' + st.totalKills + '</div>' +
                    '<div class="meta-item"><b>累计时长</b>' + formatTime(st.totalTime) + '</div>' +
                    '<div class="meta-item"><b>首领首杀 / 击败</b>' + Object.keys(st.bossFirstKill).length +
                        ' / ' + st.totalBossKills + '</div>' +
                    '<div class="meta-item"><b>反应 / 冲突</b>' + st.reactions + ' / ' + st.conflicts + '</div>' +
                    '<div class="meta-item"><b>诅咒宝箱 / 遗物</b>' + st.curseChests + ' / ' + st.relicsOpened + '</div>' +
                    '</div>' +
                    '<div class="meta-section-title">今日种子 ' + SR.Meta.todayKey() + '</div>' +
                    '<div class="meta-item">' + (daily ? '今日最佳：' + formatTime(daily.bestTime) +
                        ' · Lv.' + daily.bestLevel + ' · 击杀 ' + daily.maxKills +
                        (daily.cleared ? ' · 已通关' : '') : '今日尚无记录') + '</div>' +
                    '<div class="meta-section-title">角色 × 地图个人最佳（时间 / 等级）</div>' +
                    '<div class="meta-body"><table class="meta-table"><tr><th>角色</th>' +
                    C.dungeon.mapOrder.map(function (th) {
                        return '<th>' + C.dungeon.themes[th].name + '</th>';
                    }).join('') + '</tr>' + rows + '</table></div>';
            }
            const btn = $('clearMetaBtn');
            btn.classList.toggle('confirm', this.clearMetaArmed);
            btn.textContent = this.clearMetaArmed ? '再次点击确认清空' : '清空本地记录';
        }

        clearLocalMeta() {
            if (!this.clearMetaArmed) {
                this.clearMetaArmed = true;
                this.renderMetaPanel();
                clearTimeout(this._clearMetaTimer);
                this._clearMetaTimer = setTimeout(() => {
                    this.clearMetaArmed = false;
                    if (!$('metaPanel').classList.contains('hidden')) this.renderMetaPanel();
                }, 5000);
                return;
            }
            this.clearMetaArmed = false;
            clearTimeout(this._clearMetaTimer);
            SR.Meta && SR.Meta.clear();
            this.renderMetaPanel();
            this.refreshDailyHint();
        }

        continueSnapshot() {
            const data = SR.Platform ? SR.Platform.loadSnapshot() : null;
            if (!data) { this.refreshContinueBtn(); return; }
            const g = new SR.Game({
                seed: data.seedText, characterId: data.characterId,
                themeId: data.themeId, attackMode: data.attackMode,
                mutation: data.mutation || null,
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
            $('mutationCards').addEventListener('click', (e) => {
                const btn = e.target.closest('.mutation-card');
                if (!btn || btn.disabled) return;
                this.selectedMutation = btn.getAttribute('data-mutation') || 'standard';
                this.buildMutationCards();
            });
            $('seedInput').addEventListener('input', () => this.buildMutationCards());
            $('dailySeedBtn').addEventListener('click', () => {
                const key = SR.Meta ? SR.Meta.todayKey() : 'D-20261227';
                $('seedInput').value = key;
                this.selectedMutation = 'standard';
                this.refreshDailyHint();
            });
            $('metaBtn').addEventListener('click', () => this.openMetaPanel());
            $('closeMetaBtn').addEventListener('click', () => $('metaPanel').classList.add('hidden'));
            $('metaTabs').addEventListener('click', (e) => {
                const btn = e.target.closest('.meta-tab');
                if (!btn) return;
                this.metaTab = btn.getAttribute('data-tab');
                this.renderMetaPanel();
            });
            $('metaBody').addEventListener('click', (e) => {
                const btn = e.target.closest('.meta-subtab');
                if (!btn) return;
                this.metaCodexCat = btn.getAttribute('data-cat');
                this.renderMetaPanel();
            });
            $('clearMetaBtn').addEventListener('click', () => this.clearLocalMeta());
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
                this.refreshDailyHint();
            });
            $('copyResultBtn').addEventListener('click', () => this.copyResultText());
            $('shareCardBtn').addEventListener('click', () => this.openShareModal());
            $('shareCloseBtn').addEventListener('click', () => $('shareModal').classList.add('hidden'));
            $('shareDownloadBtn').addEventListener('click', () => {
                if (!this.shareCanvas) return;
                try {
                    const link = document.createElement('a');
                    const seed = this.game ? this.game.seedText : 'run';
                    link.download = '星辉回廊-战绩-' + seed + '.png';
                    link.href = this.shareCanvas.toDataURL('image/png');
                    link.click();
                } catch (_) {}
            });
            $('shareCopyBtn').addEventListener('click', () => {
                if (!this.shareCanvas || typeof ClipboardItem === 'undefined' ||
                    !navigator.clipboard || !navigator.clipboard.write) return;
                try {
                    this.shareCanvas.toBlob(function (blob) {
                        if (!blob) return;
                        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
                            .then(function () {
                                const btn = $('shareCopyBtn');
                                btn.textContent = '已复制 ✓';
                                setTimeout(function () { btn.textContent = '复制图片'; }, 1800);
                            }).catch(function () {});
                    }, 'image/png');
                } catch (_) {}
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

        startGame(seed, characterId, themeId, mode, form) {
            SR.Platform && SR.Platform.clearSnapshot();
            this.selectedChar = characterId;
            this.selectedTheme = themeId;
            this.selectedMode = mode || C.characters.find(function (c) { return c.id === characterId; }).attackType;
            const kit = C.characterKits[characterId] || {};
            const attackForm = form || kit[this.selectedMode] || null;
            $('seedInput').value = seed;
            // 每日种子强制标准模式；随机变异用独立派生 RNG，严禁消耗主 rng
            let mutation = null;
            if (!/^D-\d{8}$/.test(seed) && this.selectedMutation && this.selectedMutation !== 'standard') {
                if (this.selectedMutation === 'random') {
                    const drng = SR.createRng(SR.hashSeed(seed + '|mutation'));
                    mutation = drng.pick(C.mutations).id;
                } else mutation = this.selectedMutation;
            }
            this.game = new SR.Game({
                seed: seed, characterId: characterId, themeId: themeId,
                attackMode: this.selectedMode, attackForm: attackForm, mutation: mutation,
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
                    if (g.phase === 'playing') g.cycleAttackMode();
                    return;
                }
                const digit = /^Digit([1-4])$/.exec(code) || /^Numpad([1-4])$/.exec(code);
                const n = digit ? Number(digit[1]) : (/^[1-4]$/.test(key) ? Number(key) : 0);
                if (n) {
                    if (g.phase === 'upgrade' && n <= g.upgradeChoices.length) { g.chooseUpgrade(n - 1); return; }
                    if (g.phase === 'element') { g.chooseElement(n - 1); return; }
                    if (g.phase === 'fusion') { g.chooseFusion(n - 1); return; }
                    if (g.phase === 'relic' && n <= g.relicChoices.length) { g.chooseRelic(n - 1); return; }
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
                        g.ensureStagePactChoices();
                        if (g.phase === 'boss_clear') {
                            if (g.pactSelected) g.nextStage();
                        } else g.continueEndless();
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
            // 切后台自动暂停：复用现有 paused 状态与暂停面板，回来后由玩家手动继续
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) return;
                this.clearInput();
                const g = this.game;
                if (g && !g.paused && g.phase === 'playing') {
                    g.paused = true;
                    this.syncPanels();
                }
            });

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
            $('modeBtn').addEventListener('click', () => this.game && this.game.cycleAttackMode());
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
                if (SR.Platform.saveSnapshot(this.game)) {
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
            $('stagePactCards').addEventListener('click', (e) => {
                const btn = e.target.closest('.pact-card');
                if (!btn || !this.game) return;
                if (this.game.chooseStagePact(btn.getAttribute('data-pact'))) {
                    this.renderStageClearPanel(this.game);
                }
            });
            $('stageEndBtn').addEventListener('click', () => this.game && this.game.finishRun(true));
            $('stageNextBtn').addEventListener('click', () => {
                if (this.game && this.game.phase === 'boss_clear' && this.game.pactSelected) {
                    this.game.nextStage();
                }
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
            bind('landscapeExitBtn', () => this.exitFullscreen());
            bind('touchDashBtn', () => {
                if (this.game && this.game.phase === 'playing' && !this.game.paused) {
                    this.game.input.dash = true;
                }
            });
            bind('touchModeBtn', () => {
                if (this.game && this.game.phase === 'playing') this.game.cycleAttackMode();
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

        /* 横屏顶部 HUD：点贴边开关隐藏 / 展开，同时兼容上滑收起、下滑展开手势 */
        setHudCollapsed(collapsed) {
            document.body.classList.toggle('hud-collapsed', !!collapsed);
            const handle = $('hudHandle');
            if (handle) handle.textContent = collapsed ? '⌄ 展开面板' : '⌃ 隐藏面板';
            this.syncViewport();
        }

        bindHudGesture() {
            const hud = document.querySelector('.hud-top');
            const handle = $('hudHandle');
            const wrap = $('arena-wrap');
            if (!hud || !handle || !wrap) return;
            const isLandscape = () => document.body.classList.contains('landscape-mode') ||
                document.body.classList.contains('pseudo-fullscreen') ||
                document.body.classList.contains('is-fullscreen');
            const collapsed = () => document.body.classList.contains('hud-collapsed');
            const rotated = () => document.body.classList.contains('landscape-mode');
            const edgeDistance = (rect, x, y) => rotated()
                ? Math.max(0, rect.right - x) : Math.max(0, y - rect.top);
            let start = null;
            const begin = (x, y, id, target) => {
                if (!this.mobileUI || !isLandscape()) return;
                if (target && target.closest && target.closest('.joystick, .touch-actions')) return;
                const onHud = hud.contains(target) || handle.contains(target);
                const nearEdge = edgeDistance(wrap.getBoundingClientRect(), x, y) <= 110;
                if (!onHud && !nearEdge) return;
                start = { x: x, y: y, id: id, handled: false };
            };
            // 达到阈值立即触发，不等抬手：避免内嵌浏览器在触摸滚动时发 pointercancel 丢失手势
            const progress = (x, y) => {
                if (!start || start.handled) return;
                // 软件旋转 90° 后，用户视角的「上/下」对应物理 x 的负/正方向
                const up = rotated() ? (start.x - x) : (start.y - y);
                const cross = rotated() ? Math.abs(y - start.y) : Math.abs(x - start.x);
                if (Math.abs(up) <= 24 || Math.abs(up) <= cross * 1.2) return;
                start.handled = true;
                if (up > 0 && !collapsed()) this.setHudCollapsed(true);
                else if (up < 0 && collapsed()) this.setHudCollapsed(false);
            };
            const end = () => { start = null; };
            const pDown = (e) => begin(e.clientX, e.clientY, e.pointerId, e.target);
            const pMove = (e) => progress(e.clientX, e.clientY);
            const pUp = (e) => { progress(e.clientX, e.clientY); end(); };
            const tStart = (e) => {
                const t = e.touches[0];
                if (t) begin(t.clientX, t.clientY, t.identifier, e.target);
            };
            const tMove = (e) => {
                const t = e.touches[0];
                if (!t || !start) return;
                progress(t.clientX, t.clientY);
                if (start && start.handled && e.cancelable) e.preventDefault();
            };
            const tEnd = (e) => {
                const t = e.changedTouches && e.changedTouches[0];
                if (t) progress(t.clientX, t.clientY);
                end();
            };
            [hud, wrap].forEach((el) => {
                el.addEventListener('pointerdown', pDown);
                el.addEventListener('pointermove', pMove);
                el.addEventListener('pointerup', pUp);
                el.addEventListener('pointercancel', end);
                el.addEventListener('touchstart', tStart, { passive: true });
                el.addEventListener('touchmove', tMove, { passive: false });
                el.addEventListener('touchend', tEnd, { passive: true });
                el.addEventListener('touchcancel', end, { passive: true });
            });
            handle.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.setHudCollapsed(!collapsed());
            });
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
            ['upgradePanel', 'elementPanel', 'fusionPanel', 'relicPanel', 'stageClearPanel',
                'victoryPanel', 'pausePanel']
                .forEach(function (id) { $(id).classList.add('hidden'); });
            if (!g) return;
            if (g.phase === 'upgrade') this.renderUpgradePanel(g);
            else if (g.phase === 'element') this.renderElementPanel(g);
            else if (g.phase === 'fusion') this.renderFusionPanel(g);
            else if (g.phase === 'relic') this.renderRelicPanel(g);
            else if (g.phase === 'boss_clear') this.renderStageClearPanel(g);
            else if (g.phase === 'victory_choice') $('victoryPanel').classList.remove('hidden');
            else if (g.phase === 'result') { this.showScreen('result'); this.renderResult(g); }
            else if (g.paused) $('pausePanel').classList.remove('hidden');
        }

        renderUpgradePanel(g) {
            const n = g.upgradeChoices.length;
            const countText = n === 4 ? '四选一' : '三选一';
            const eyebrow = g.upgradeContext === 'quest' ? 'QUEST REWARD · 额外抽卡'
                : 'LEVEL UP · 属性卡' + countText;
            $('upgradeEyebrow').textContent = eyebrow;
            $('upgradeTitle').textContent = g.hasPact('minimalism')
                ? '极简主义 · 属性卡四选一（仅白 / 蓝）' : '选择一张属性卡';
            $('upgradeDesc').textContent = g.hasPact('minimalism')
                ? '极简主义赌约生效：属性卡只出现白 / 蓝品质，但每次升级多 1 张可选。按 1 ~ 4 快速选择。'
                : '卡面数值为属性增幅（10%~50%），按增幅划分普通 / 精英 / 史诗 / 传说；幸运越高越容易抽到高品质卡牌。按 1 ~ ' +
                  n + ' 快速选择。';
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

        renderRelicPanel(g) {
            const wrap = $('relicCards');
            wrap.innerHTML = '';
            g.relicChoices.forEach((r, i) => {
                const btn = document.createElement('button');
                btn.className = 'choice-card';
                btn.style.setProperty('--tier', '#b57cff');
                btn.style.setProperty('--tierGlow', '#ddc4ff');
                btn.innerHTML =
                    '<span class="uc-key">' + (i + 1) + '</span>' +
                    '<div class="choice-icon">' + r.icon + '</div>' +
                    '<div class="uc-name">' + r.name + '</div>' +
                    '<div class="uc-desc">' + r.desc + '</div>';
                btn.addEventListener('click', () => g.chooseRelic(i));
                wrap.appendChild(btn);
            });
            $('relicPanel').classList.remove('hidden');
        }

        renderStagePactPanel(g) {
            const wrap = $('stagePactWrap');
            const cards = $('stagePactCards');
            if (!g.stagePactChoices || !g.stagePactChoices.length) {
                wrap.classList.add('hidden');
                cards.innerHTML = '';
                return;
            }
            wrap.classList.remove('hidden');
            cards.innerHTML = '';
            g.stagePactChoices.forEach((p) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'choice-card pact-card' +
                    (g.pactSelected && g.stagePacts.indexOf(p.id) >= 0 ? ' selected' : '');
                btn.setAttribute('data-pact', p.id);
                btn.style.setProperty('--tier', '#b57cff');
                btn.style.setProperty('--tierGlow', '#ddc4ff');
                btn.innerHTML =
                    '<div class="choice-icon">' + p.icon + '</div>' +
                    '<div class="uc-name">' + p.name + '</div>' +
                    '<div class="uc-desc">' + p.desc + '</div>' +
                    '<div class="pact-line pact-good">收益：' + p.benefit + '</div>' +
                    '<div class="pact-line pact-bad">代价：' + p.cost + '</div>';
                cards.appendChild(btn);
            });
        }

        renderStageClearPanel(g) {
            g.ensureStagePactChoices();
            const endless = !!g.endlessPact;
            const nextStage = g.stageIndex + 2;
            $('stageClearEyebrow').textContent = 'BOSS DEFEATED · 第 ' + g.clearedBosses + '/' +
                C.progression.stages + ' 首领' + (endless ? ' · 无尽轮回' : '');
            $('stageClearTitle').textContent = endless
                ? '无尽首领已击败 · 星轨赌约' : '第 ' + (g.stageIndex + 1) + ' 关首领已击败';
            $('stageClearDesc').textContent = '击败首领「' + (g.statsRuntime.bossType || '未知') +
                '」。可就此结束结算，或保留角色与怪物的全部属性' +
                (endless ? '进入下一轮无尽挑战' : '进入第 ' + nextStage + ' 关（难度 ×' +
                    C.progression.stageDifficulty[Math.min(nextStage - 1, C.progression.stages - 1)].toFixed(2) +
                    '，首领战斗耗时不计入下一次首领倒计时）') + '；进入前需先选定一条星轨赌约。';
            this.renderStagePactPanel(g);
            const nextBtn = $('stageNextBtn');
            nextBtn.textContent = endless ? '继续无尽挑战 →' : '进入第 ' + nextStage + ' 关 →';
            nextBtn.disabled = !g.pactSelected;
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
                '<div>开局变异：<b>' + r.mutationName + '</b> · 星轨赌约：<b>' +
                (r.pactNames.join('、') || '未选择') + '</b></div>' +
                '<div>单法术契约：<b>' + (r.contract ? '已解锁' : '未解锁') + '</b> · 种子：<b>' + r.seed + '</b></div>';
            $('restartSeed').value = r.seed;
            this.lastResultSummary = r;
            const dailyEl = $('resultDaily');
            if (r.dailyBest) {
                const b = r.dailyBest;
                dailyEl.textContent = '每日种子 ' + r.seed + ' · 今日最佳：' + formatTime(b.bestTime) +
                    ' · Lv.' + b.bestLevel + ' · 击杀 ' + b.maxKills +
                    (b.cleared ? ' · 已通关' : '') + (r.isNewDailyBest ? '（本局刷新 🎉）' : '');
                dailyEl.classList.remove('hidden');
            } else dailyEl.classList.add('hidden');
            const achEl = $('resultAchievements');
            if (r.newAchievements && r.newAchievements.length) {
                const names = r.newAchievements.map(function (id) {
                    const a = SR.Meta && SR.Meta.ACHIEVEMENTS.find(function (x) { return x.id === id; });
                    return a ? '🏆 ' + a.name : id;
                });
                achEl.textContent = '本局新解锁成就（零数值奖励）：' + names.join(' · ');
                achEl.classList.remove('hidden');
            } else achEl.classList.add('hidden');
        }

        buildResultText(g, r) {
            const elText = r.elements.map(function (id) {
                return SR.ELEMENTS[id].name;
            }).join('·') || '无';
            const fusText = r.fusions.map(function (id) {
                const f = SR.fusionFor(id);
                return f ? f.name : id;
            }).join('·') || '无';
            let sigText = '未选择';
            for (const key of Object.keys(C.signatureCards)) {
                const s = C.signatureCards[key].find(function (x) { return x.id === r.signatureChoice; });
                if (s) { sigText = s.name; break; }
            }
            const d = new Date();
            const date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
                '-' + String(d.getDate()).padStart(2, '0');
            return [
                '【星辉回廊】战绩分享',
                '角色：' + r.character + ' ｜ 地图：' + r.theme + '（难度 ×' + g.mapDifficulty().toFixed(2) + '）',
                '种子：#' + r.seed + (/^D-\d{8}$/.test(r.seed) ? '（每日种子）' : ''),
                '结果：' + (r.cleared ? '通关结算' : '阵亡 · ' + r.causeOfDeath) + ' ｜ 存活：' + formatTime(r.time),
                '等级：Lv.' + r.level + '（技能 Lv.' + r.spellLevel + '） ｜ 击杀：' + r.kills +
                    ' ｜ DPS：' + r.dps.toFixed(1),
                '最高反应连击：×' + r.maxReactionCombo + ' ｜ 击败首领：' + r.clearedBosses + '/' + C.progression.stages,
                '构筑：元素 ' + elText + ' ｜ 融合 ' + fusText +
                    ' ｜ 遗物 ' + (r.relics.map(function (x) { return x.name; }).join('、') || '无') +
                    ' ｜ 流派 ' + sigText + (r.contract ? ' ｜ 单法术契约' : ''),
                '规则：变异 ' + r.mutationName + ' ｜ 星轨赌约 ' +
                    (r.pactNames.join('、') || '无'),
                '日期：' + date,
            ].join('\n');
        }

        copyResultText() {
            const g = this.game;
            if (!g) return;
            const text = this.buildResultText(g, this.lastResultSummary || g.resultSummary());
            const done = () => {
                const btn = $('copyResultBtn');
                btn.textContent = '已复制 ✓';
                clearTimeout(this._copyTimer);
                this._copyTimer = setTimeout(function () { btn.textContent = '复制战绩'; }, 1800);
            };
            const fallback = () => {
                try {
                    const ta = document.createElement('textarea');
                    ta.value = text;
                    ta.setAttribute('readonly', '');
                    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
                    document.body.appendChild(ta);
                    ta.select();
                    const ok = document.execCommand && document.execCommand('copy');
                    document.body.removeChild(ta);
                    if (ok) done();
                    else this.showCopyFallback(text);
                } catch (_) { this.showCopyFallback(text); }
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(done).catch(fallback);
            } else fallback();
        }

        showCopyFallback(text) {
            const btn = $('copyResultBtn');
            btn.textContent = '请手动复制';
            clearTimeout(this._copyTimer);
            this._copyTimer = setTimeout(function () { btn.textContent = '复制战绩'; }, 2600);
            try { window.prompt('复制战绩文本：', text); } catch (_) {}
        }

        drawShareCard(g, r, canvas) {
            const ctx = canvas.getContext('2d');
            const W = canvas.width, H = canvas.height;
            const INK = '#251b3d';
            const font = '"PingFang SC", "Microsoft YaHei", sans-serif';
            const roundRect = function (x, y, w, h, rad) {
                ctx.beginPath();
                ctx.moveTo(x + rad, y);
                ctx.arcTo(x + w, y, x + w, y + h, rad);
                ctx.arcTo(x + w, y + h, x, y + h, rad);
                ctx.arcTo(x, y + h, x, y, rad);
                ctx.arcTo(x, y, x + w, y, rad);
                ctx.closePath();
            };
            const block = function (x, y, w, h, fill, border) {
                roundRect(x, y, w, h, 22);
                ctx.fillStyle = fill || '#fffdf9';
                ctx.fill();
                ctx.strokeStyle = border || INK;
                ctx.lineWidth = 4;
                ctx.stroke();
            };
            const text = function (s, x, y, size, color, align, weight) {
                ctx.fillStyle = color || INK;
                ctx.font = (weight || '800') + ' ' + size + 'px ' + font;
                ctx.textAlign = align || 'left';
                ctx.fillText(String(s), x, y);
            };

            // 背景：赛璐璐渐变 + 星轨纹样
            const bg = ctx.createLinearGradient(0, 0, W, H);
            bg.addColorStop(0, '#f7f0ff');
            bg.addColorStop(0.55, '#e9e5ff');
            bg.addColorStop(1, '#ffe8f1');
            ctx.fillStyle = bg;
            ctx.fillRect(0, 0, W, H);
            ctx.save();
            ctx.strokeStyle = 'rgba(139, 124, 246, 0.18)';
            ctx.lineWidth = 3;
            ctx.setLineDash([14, 12]);
            for (let i = 0; i < 4; ++i) {
                ctx.beginPath(); ctx.arc(W * 0.82, 210, 110 + i * 70, 0, Math.PI * 2); ctx.stroke();
            }
            ctx.setLineDash([]);
            ctx.restore();
            for (let i = 0; i < 22; ++i) {
                const sx = (i * 173 + 67) % W;
                const sy = (i * 241 + 111) % H;
                const sr = 3 + (i % 3) * 2;
                ctx.fillStyle = i % 3 === 0 ? '#ffd54f' : '#b6a6f5';
                ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
            }
            block(24, 24, W - 48, H - 48, 'rgba(255,253,249,0.9)', INK);

            // 顶部标题与角色立绘
            text('星辉回廊', 64, 124, 72, '#5b4bc4', 'left', '900');
            text('STARLIGHT CORRIDOR · 战绩卡片', 68, 166, 22, '#9a8dc9', 'left', '700');
            ctx.save();
            ctx.translate(742, 176);
            ctx.scale(2.3, 2.3);
            SR.Sprites.drawPlayer(ctx, 0, 0, g.character.id, -0.35, 0.4, {});
            ctx.restore();

            block(64, 206, 620, 116, '#f2ecff', '#b6a6f5');
            text(g.character.name + ' · ' + g.character.title, 88, 252, 30, INK);
            text('地图：' + g.theme.name + '（难度 ×' + g.mapDifficulty().toFixed(2) + '）', 88, 294, 22, '#6b628a', 'left', '700');

            // 种子与结果条
            const isDaily = /^D-\d{8}$/.test(r.seed);
            block(64, 342, 772, 86, isDaily ? '#fff6dc' : '#f2ecff', isDaily ? '#ffbe4f' : '#b6a6f5');
            text('种子 #' + r.seed + (isDaily ? '  ·  每日种子' : ''), 88, 382, 24, '#6c4dd6');
            text(r.cleared ? '✦ 通关结算' : '阵亡 · ' + r.causeOfDeath, 88, 414, 22,
                r.cleared ? '#2e9e6b' : '#c94b75', 'left', '800');

            // 核心成绩 2 × 3
            const tiles = [
                ['存活时间', formatTime(r.time)],
                ['等级', 'Lv.' + r.level + ' / 技能 Lv.' + r.spellLevel],
                ['击败敌人', String(r.kills)],
                ['DPS', r.dps.toFixed(1)],
                ['最高反应连击', '×' + r.maxReactionCombo],
                ['击败首领', r.clearedBosses + ' / ' + C.progression.stages],
            ];
            tiles.forEach(function (t, i) {
                const x = 64 + (i % 2) * 396;
                const y = 448 + Math.floor(i / 2) * 118;
                block(x, y, 376, 100, '#fffdf9', '#d8d0f2');
                text(t[0], x + 22, y + 38, 20, '#8b7ca8', 'left', '700');
                text(t[1], x + 22, y + 78, 32, INK, 'left', '900');
            });

            // 构筑标签
            block(64, 812, 772, 244, '#fff6fb', '#ffb3c6');
            text('本局构筑', 90, 854, 26, '#c94b75');
            const elText = r.elements.map(function (id) { return SR.ELEMENTS[id].name; }).join(' · ') || '无';
            const fusText = r.fusions.map(function (id) {
                const f = SR.fusionFor(id); return f ? f.name : id;
            }).join(' · ') || '无';
            let sigText = '未选择';
            for (const key of Object.keys(C.signatureCards)) {
                const s = C.signatureCards[key].find(function (x) { return x.id === r.signatureChoice; });
                if (s) { sigText = s.name; break; }
            }
            const lines = [
                '元素：' + elText + '   融合：' + fusText,
                '遗物：' + (r.relics.map(function (x) { return x.name; }).join('、') || '无'),
                '专属流派：' + sigText + (r.contract ? '   单法术契约：已解锁' : ''),
                '变异：' + r.mutationName + '   赌约：' + (r.pactNames.join('、') || '无'),
                '属性卡：' + r.cards.length + ' 张   任务完成：' + r.questsCompleted,
            ];
            lines.forEach(function (line, i) { text(line, 90, 888 + i * 33, 19, INK, 'left', '700'); });

            const d = new Date();
            const date = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
                '-' + String(d.getDate()).padStart(2, '0');
            text(date + (isDaily ? '  ·  ' + r.seed + ' 每日挑战' : '') +
                '  ·  死亡完全归零 / 零局外数值成长', W / 2, 1112, 20, '#8b7ca8', 'center', '700');
        }

        openShareModal() {
            const g = this.game;
            if (!g) return;
            const r = this.lastResultSummary || g.resultSummary();
            const src = $('sharePreview');
            this.drawShareCard(g, r, src);
            this.shareCanvas = src;
            const copyBtn = $('shareCopyBtn');
            const canCopy = typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write;
            copyBtn.classList.toggle('hidden', !canCopy);
            $('shareModal').classList.remove('hidden');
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
            const formDef = C.attackForms[g.attackMode] || C.attackForms.ranged;
            const nextForm = C.attackForms[C.attackFormOrder[
                (C.attackFormOrder.indexOf(g.attackMode) + 1) % C.attackFormOrder.length]];
            const tags = [];
            tags.push('<span class="tag-chip">' + formDef.icon + ' ' + formDef.name + '</span>');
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
            if (g.mutation) {
                const m = C.mutations.find(function (x) { return x.id === g.mutation; });
                if (m) tags.push('<span class="tag-chip fusion">' + m.icon + ' ' + m.name + '</span>');
            }
            for (const pid of g.stagePacts) {
                const pact = C.stagePacts.find(function (x) { return x.id === pid; });
                if (pact) tags.push('<span class="tag-chip el">' + pact.icon + ' ' + pact.name + '</span>');
            }
            if (g.stats.magnet > 0) {
                tags.push('<span class="tag-chip el">🧲 磁铁 ' + Math.ceil(g.stats.magnet) + 's</span>');
            }
            const tagsHtml = tags.join('');
            if (tagsHtml !== this.lastBuildTagsHtml) {
                this.lastBuildTagsHtml = tagsHtml;
                $('hudBuildTags').innerHTML = tagsHtml;
            }
            $('modeBtn').textContent = 'F 切 ' + nextForm.name;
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
                $('touchModeBtn').innerHTML = nextForm.icon + '<small>切换</small>';
            }
            const terrainHud = $('terrainHud');
            if (terrainHud) {
                const gDef = g.groundType ? C.terrain.types[g.groundType] : null;
                if (gDef) {
                    const tips = [];
                    if (gDef.flow) tips.push(g.groundType === 'wind' ? '顺风推力' : '水流推力');
                    if (gDef.conductive) tips.push('雷电导电 ×' + C.terrain.mechanics.riverLightningMult);
                    if (gDef.slide) tips.push('冰面滑行');
                    if (gDef.dps) tips.push(gDef.acid ? '腐蚀双方' : '灼烧双方');
                    if (gDef.attackIntervalMult) tips.push('攻速 +' +
                        Math.round((1 / gDef.attackIntervalMult - 1) * 100) + '% · 减伤 ' +
                        Math.round((gDef.damageReduction || 0) * 100) + '%');
                    terrainHud.textContent = gDef.icon + ' ' + gDef.name +
                        (tips.length ? ' · ' + tips.join(' / ') : ' · 地形减速');
                    terrainHud.classList.remove('hidden');
                } else {
                    terrainHud.classList.add('hidden');
                }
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
                    clamp(g.reactionComboTimer / g.comboWindow() * 100, 0, 100) + '%';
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
            else if (!this.toastLocked) toast.classList.add('hidden');

            const pendingEl = $('pendingBtn');
            if (g.phase === 'playing' && g.pendingChoices.length) {
                const label = { upgrade: '升级抽卡', element: '元素铭刻', fusion: '元素融合',
                    relic: '诅咒免疫 · 选遗物' };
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
                : g.phase === 'relic' ? '诅咒免疫 · 2 件遗物二选一'
                : (g.pendingChoices.length ? '待领 ' + g.pendingChoices.length + ' 项选择 · ' : '') +
                  '敌人 ' + g.enemies.length + '/' + C.spawn.maxOnScreen +
                  (g.stats.magnet > 0 ? ' · 🧲 磁铁 ' + Math.ceil(g.stats.magnet) + 's' : '') +
                  (g.reactionCombo > 0 ? ' · 元素连击 ×' + g.reactionCombo : '') +
                  (g.curseWavesLeft > 0 ? ' · 诅咒 ' + g.curseWavesLeft + ' 波' : '') +
                  (g.forcedCritCharges > 0 ? ' · 必暴击 ×' + g.forcedCritCharges : '') +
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
                '<div class="calc-row"><span>当前攻击形态（F 切换）</span><b>' +
                (C.attackForms[g.attackMode] || C.attackForms.ranged).name + ' · ' + w.name + '</b></div>' +
                '<div class="calc-row"><span>地形法则</span><b>' +
                (C.terrain.themes[g.theme.id] || {}).name + '</b></div>' +
                '<div class="formula">常规 = (技能×0.75 + 基础×50%) × ' + C.stats.damageScale +
                '<br>暴击 = 常规 × 暴击伤害倍率<br>吸血单次 ≤5%、全局累计 ≤20% 最大生命<br>' +
                ((C.terrain.themes[g.theme.id] || {}).desc || '') + '</div>';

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
            const mutationText = (function () {
                if (!g.mutation) return '标准（无变异）';
                const m = C.mutations.find(function (x) { return x.id === g.mutation; });
                return m ? m.icon + ' ' + m.name + ' · ' + m.desc : g.mutation;
            })();
            const pactText = g.stagePacts.length ? g.stagePacts.map(function (id) {
                const p = C.stagePacts.find(function (x) { return x.id === id; });
                return p ? p.icon + ' ' + p.name : id;
            }).join('、') : '尚未选择（击败第 1、2 关首领后二选一）';
            $('bonusList').innerHTML =
                '<div>遗物：' + relicText + '</div>' +
                '<div>卷轴：' + scrollText + '</div>' +
                '<div>任务：' + questText + '</div>' +
                '<div>开局变异：' + mutationText + '</div>' +
                '<div>星轨赌约：' + pactText + '</div>' +
                '<div>经验拾取：默认贴近 ' + C.player.pickupRadius + 'px 拾取 · 磁铁卡激活 ' +
                C.stats.magnetDuration + ' 秒全屏吸附</div>';
        }
    }

    SR.App = App;
})(window.SR);
