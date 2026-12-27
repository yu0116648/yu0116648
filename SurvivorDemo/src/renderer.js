/* Canvas 2D 渲染：二次元卡通石厅、特效区域、中央岩石、角色与战斗反馈 */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const C = SR.CONFIG;
    const clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };

    class Renderer {
        constructor(canvas) {
            this.canvas = canvas;
            this.ctx = canvas.getContext('2d');
            this.dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
            this.viewW = 0;
            this.viewH = 0;
            this.time = 0;
            this.camX = 0;
            this.camY = 0;
            this.roomCacheKey = null;       // 按 theme.id 缓存静态石厅底板
            this.roomCacheCanvas = null;
            // 固定种子生成柔和石材斑点，无棋盘格
            let s = 20261226;
            const rnd = function () {
                s = (s * 1664525 + 1013904223) >>> 0;
                return s / 4294967296;
            };
            this.floorDetails = [];
            for (let i = 0; i < 320; ++i) {
                this.floorDetails.push({
                    x: rnd() * C.canvas.roomWidth,
                    y: rnd() * C.canvas.roomHeight,
                    r: 1.5 + rnd() * 4,
                    a: 0.03 + rnd() * 0.05,
                });
            }
            // 主题环境漂浮粒子：花瓣 / 符文 / 火星 / 冰晶 / 星屑
            this.ambient = [];
            for (let i = 0; i < 80; ++i) {
                this.ambient.push({
                    x: rnd() * C.canvas.roomWidth,
                    y: rnd() * C.canvas.roomHeight,
                    r: 1.6 + rnd() * 3.2,
                    vx: (rnd() - 0.5) * 12,
                    vy: -6 - rnd() * 16,
                    phase: rnd() * Math.PI * 2,
                });
            }
        }

        /* 视口剔除：含外扩边距，Boss 与玩家由调用方始终绘制 */
        inView(x, y, r, pad) {
            const m = pad === undefined ? 60 : pad;
            return x + r >= this.camX - m && x - r <= this.camX + this.viewW + m &&
                y + r >= this.camY - m && y - r <= this.camY + this.viewH + m;
        }

        draw(game, dt) {
            this.time += dt || 0;
            const ctx = this.ctx;
            const vp = SR.viewport();
            const viewW = vp.w;
            const viewH = vp.h;
            if (this.viewW !== viewW || this.viewH !== viewH) {
                this.viewW = viewW;
                this.viewH = viewH;
                this.canvas.width = Math.round(viewW * this.dpr);
                this.canvas.height = Math.round(viewH * this.dpr);
                ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
            }
            const cam = SR.cameraFor(game, vp);
            const camX = cam.x;
            const camY = cam.y;
            this.camX = camX;
            this.camY = camY;

            ctx.save();
            ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
            ctx.clearRect(0, 0, viewW, viewH);
            ctx.fillStyle = '#e8e4f8';
            ctx.fillRect(0, 0, viewW, viewH);
            ctx.translate(-camX, -camY);

            this.drawRoom(ctx, game);
            this.drawTerrain(ctx, game);
            this.drawAmbient(ctx, game);
            this.drawZone(ctx, game);
            this.drawBossTelegraph(ctx, game);
            this.drawHazards(ctx, game);
            this.drawRelicFx(ctx, game);
            this.drawObstacles(ctx, game);
            this.drawPortals(ctx, game);
            this.drawProps(ctx, game);
            this.drawPickups(ctx, game);
            this.drawEnemies(ctx, game);
            if (game.boss) this.drawBoss(ctx, game.boss);
            this.drawProjectiles(ctx, game);
            this.drawMeteors(ctx, game);
            this.drawEffects(ctx, game);
            this.drawPlayer(ctx, game);
            this.drawFloats(ctx, game);
            ctx.restore();

            this.drawVignette(ctx, game, viewW, viewH);
        }

        /* 静态石厅底板按 theme.id 离屏缓存（渐变 + 320 石斑 + 砖线），动态法阵仍每帧绘制 */
        drawRoom(ctx, game) {
            const w = C.canvas.roomWidth;
            const h = C.canvas.roomHeight;
            const t = C.canvas.wallThickness;
            const th = game.theme;
            if (this.roomCacheKey !== th.id || !this.roomCacheCanvas) {
                const cache = document.createElement('canvas');
                cache.width = w;
                cache.height = h;
                const cctx = cache.getContext('2d');
                // 明亮二次元石厅：柔和奶白渐变，无棋盘格
                const grad = cctx.createRadialGradient(w * 0.5, h * 0.42, 80,
                    w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
                grad.addColorStop(0, th.floorTop);
                grad.addColorStop(1, th.floorBottom);
                cctx.fillStyle = grad;
                cctx.fillRect(0, 0, w, h);

                // 装饰性浅石斑与花瓣点
                for (const d of this.floorDetails) {
                    cctx.fillStyle = 'rgba(120, 130, 180, ' + d.a + ')';
                    cctx.beginPath(); cctx.arc(d.x, d.y, d.r, 0, Math.PI * 2); cctx.fill();
                }

                // 矩形石墙（浅蓝灰 + 砖缝 + 卡通描边）
                cctx.fillStyle = '#c7d2ee';
                cctx.fillRect(0, 0, w, t);
                cctx.fillRect(0, h - t, w, t);
                cctx.fillRect(0, 0, t, h);
                cctx.fillRect(w - t, 0, t, h);
                cctx.strokeStyle = 'rgba(90, 102, 145, 0.32)';
                cctx.lineWidth = 1.5;
                const brick = 72;
                for (let x = t; x < w - t; x += brick) {
                    cctx.beginPath();
                    cctx.moveTo(x, 0); cctx.lineTo(x, t);
                    cctx.moveTo(x + brick / 2, h - t); cctx.lineTo(x + brick / 2, h);
                    cctx.stroke();
                }
                for (let y = t; y < h - t; y += brick) {
                    cctx.beginPath();
                    cctx.moveTo(0, y); cctx.lineTo(t, y);
                    cctx.moveTo(w - t, y + brick / 2); cctx.lineTo(w, y + brick / 2);
                    cctx.stroke();
                }
                cctx.strokeStyle = '#7b8cc2';
                cctx.lineWidth = 3;
                cctx.strokeRect(t, t, w - t * 2, h - t * 2);
                cctx.strokeStyle = th.accent;
                cctx.globalAlpha = 0.65;
                cctx.lineWidth = 2;
                cctx.strokeRect(t + 7, t + 7, w - (t + 7) * 2, h - (t + 7) * 2);
                cctx.globalAlpha = 1;
                this.roomCacheCanvas = cache;
                this.roomCacheKey = th.id;
            }
            ctx.drawImage(this.roomCacheCanvas, 0, 0);

            // 动态主题化地面纹样：四角法阵呼吸，强化不同地图的辨识度
            const motifs = [
                [w * 0.16, h * 0.2], [w * 0.84, h * 0.2],
                [w * 0.16, h * 0.8], [w * 0.84, h * 0.8],
            ];
            ctx.save();
            ctx.strokeStyle = th.accent;
            ctx.globalAlpha = 0.14 + Math.sin(this.time * 1.4) * 0.04;
            ctx.lineWidth = 3;
            for (const m of motifs) {
                ctx.beginPath(); ctx.arc(m[0], m[1], 74, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([8, 10]);
                ctx.beginPath(); ctx.arc(m[0], m[1], 56, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                for (let i = 0; i < 6; ++i) {
                    const a = i * Math.PI / 3;
                    ctx.beginPath();
                    ctx.moveTo(m[0] + Math.cos(a) * 56, m[1] + Math.sin(a) * 56);
                    ctx.lineTo(m[0] + Math.cos(a) * 74, m[1] + Math.sin(a) * 74);
                    ctx.stroke();
                }
            }
            ctx.restore();
        }

        /* 地形层：河道水流 / 风道 / 祭坛 / 冰面 / 泥沼 / 熔岩 / 毒沼 */
        drawTerrain(ctx, game) {
            const patches = game.terrain || [];
            const t = this.time;
            for (const p of patches) {
                const def = C.terrain.types[p.type];
                if (!def) continue;
                if (p.kind === 'river') {
                    ctx.save();
                    ctx.lineCap = 'round';
                    ctx.lineJoin = 'round';
                    const trace = () => {
                        ctx.beginPath();
                        ctx.moveTo(p.points[0].x, p.points[0].y);
                        for (let i = 1; i < p.points.length; ++i) {
                            ctx.lineTo(p.points[i].x, p.points[i].y);
                        }
                    };
                    trace();
                    ctx.strokeStyle = def.edge;
                    ctx.lineWidth = p.radius * 2 + 10;
                    ctx.globalAlpha = 0.65;
                    ctx.stroke();
                    trace();
                    ctx.strokeStyle = def.color;
                    ctx.lineWidth = p.radius * 2;
                    ctx.globalAlpha = 0.78;
                    ctx.stroke();
                    // 顺流波纹与流向箭头
                    ctx.globalAlpha = 0.55;
                    ctx.strokeStyle = '#ffffff';
                    ctx.lineWidth = 2.5;
                    const ang = Math.atan2(p.flowY, p.flowX);
                    const shift = (t * Math.sign(p.flowX || p.flowY || 1) * 35) % 90;
                    for (let i = 0; i < p.points.length - 1; i += 2) {
                        const pt = p.points[i];
                        const off = Math.sin(i * 1.3 + t * 2) * 22;
                        const x = pt.x - Math.sin(ang) * off;
                        const y = pt.y + Math.cos(ang) * off;
                        ctx.beginPath();
                        ctx.moveTo(x - Math.cos(ang) * 16 + Math.sin(shift * 0.05) * 4,
                            y - Math.sin(ang) * 16);
                        ctx.lineTo(x + Math.cos(ang) * 16, y + Math.sin(ang) * 16);
                        ctx.stroke();
                    }
                    ctx.restore();
                } else if (p.shape === 'rect') {
                    ctx.save();
                    ctx.fillStyle = def.color;
                    ctx.globalAlpha = 0.28;
                    ctx.fillRect(p.x, p.y, p.w, p.h);
                    ctx.strokeStyle = def.edge;
                    ctx.lineWidth = 2;
                    ctx.setLineDash([10, 8]);
                    ctx.strokeRect(p.x, p.y, p.w, p.h);
                    ctx.setLineDash([]);
                    // 风道流动箭头
                    const ang = Math.atan2(p.flowY, p.flowX);
                    ctx.strokeStyle = def.edge;
                    ctx.globalAlpha = 0.7;
                    ctx.lineWidth = 3;
                    for (let i = 0; i < 4; ++i) {
                        const f = ((i / 4 + t * 0.25) % 1);
                        const x = p.x + p.w * (0.15 + (p.flowX ? f * 0.7 : 0.5));
                        const y = p.y + p.h * (0.15 + (p.flowY ? f * 0.7 : 0.5));
                        ctx.beginPath();
                        ctx.moveTo(x - Math.cos(ang) * 12, y - Math.sin(ang) * 12);
                        ctx.lineTo(x + Math.cos(ang) * 10, y + Math.sin(ang) * 10);
                        ctx.lineTo(x + Math.cos(ang - 0.6) * 4, y + Math.sin(ang - 0.6) * 4);
                        ctx.stroke();
                    }
                    ctx.restore();
                } else if (p.shape === 'circle') {
                    ctx.save();
                    ctx.fillStyle = def.color;
                    ctx.globalAlpha = p.type === 'altar' ? 0.24 : 0.46;
                    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
                    ctx.globalAlpha = 0.85;
                    ctx.strokeStyle = def.edge;
                    ctx.lineWidth = p.type === 'altar' ? 3 : 2;
                    ctx.setLineDash(p.type === 'altar' ? [12, 8] : [6, 10]);
                    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.stroke();
                    ctx.setLineDash([]);
                    if (p.type === 'altar') {
                        ctx.translate(p.x, p.y);
                        ctx.rotate(t * 0.4);
                        ctx.globalAlpha = 0.75;
                        for (let i = 0; i < 6; ++i) {
                            const a = i * Math.PI / 3;
                            ctx.beginPath();
                            ctx.moveTo(Math.cos(a) * p.r * 0.55, Math.sin(a) * p.r * 0.55);
                            ctx.lineTo(Math.cos(a) * p.r * 0.82, Math.sin(a) * p.r * 0.82);
                            ctx.stroke();
                        }
                        ctx.fillStyle = def.edge;
                        ctx.font = 'bold 24px sans-serif';
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(def.icon, 0, 0);
                    } else if (p.type === 'ice') {
                        ctx.strokeStyle = '#ffffff';
                        ctx.globalAlpha = 0.65;
                        for (let i = 0; i < 3; ++i) {
                            const a = i * Math.PI / 3 + 0.3;
                            ctx.beginPath();
                            ctx.moveTo(p.x - Math.cos(a) * p.r * 0.6, p.y - Math.sin(a) * p.r * 0.6);
                            ctx.lineTo(p.x + Math.cos(a) * p.r * 0.6, p.y + Math.sin(a) * p.r * 0.6);
                            ctx.stroke();
                        }
                    } else {
                        ctx.fillStyle = def.edge;
                        ctx.globalAlpha = 0.5;
                        for (let i = 0; i < 5; ++i) {
                            const a = i * 1.25 + t * 0.3;
                            ctx.beginPath();
                            ctx.arc(p.x + Math.cos(a) * p.r * 0.45,
                                p.y + Math.sin(a) * p.r * 0.45, 6 + (i % 2) * 4, 0, Math.PI * 2);
                            ctx.fill();
                        }
                    }
                    ctx.restore();
                }
            }
        }

        /* 主题漂浮粒子：让石厅有空气感与层次感 */
        drawAmbient(ctx, game) {
            const theme = game.theme.id;
            const colors = {
                hall: ['#ffc6d9', '#fff0a8', '#c7e9ff'],
                corridor: ['#c9a8ff', '#e6dcff', '#9fd8ff'],
                forge: ['#ff9a62', '#ffd06b', '#ff6b6b'],
                frost: ['#a8e8ff', '#ffffff', '#7bd5ff'],
                sanctum: ['#ffe082', '#d8b4ff', '#fff5c4'],
            }[theme] || ['#ffc6d9', '#fff0a8'];
            const rising = theme === 'forge' || theme === 'sanctum';
            ctx.save();
            for (const p of this.ambient) {
                const y = ((p.y + (rising ? -1 : 1) * this.time * Math.abs(p.vy)) %
                    C.canvas.roomHeight + C.canvas.roomHeight) % C.canvas.roomHeight;
                const x = ((p.x + this.time * p.vx + Math.sin(this.time * 1.2 + p.phase) * 14) %
                    C.canvas.roomWidth + C.canvas.roomWidth) % C.canvas.roomWidth;
                const col = colors[Math.floor(p.phase * 3) % colors.length];
                const alpha = 0.25 + Math.sin(this.time * 2.4 + p.phase) * 0.16;
                ctx.fillStyle = col;
                // 半透明外圈模拟柔光，去掉逐粒子阴影模糊与 frost 的逐粒变换
                ctx.globalAlpha = alpha * 0.28;
                ctx.beginPath(); ctx.arc(x, y, p.r * 1.9, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = alpha;
                if (theme === 'frost') {
                    ctx.fillRect(x - p.r * 0.35, y - p.r * 1.5, p.r * 0.7, p.r * 3);
                    ctx.fillRect(x - p.r * 1.5, y - p.r * 0.35, p.r * 3, p.r * 0.7);
                } else if (theme === 'forge') {
                    ctx.beginPath(); ctx.ellipse(x, y, p.r * 0.7, p.r * 1.4, 0, 0, Math.PI * 2); ctx.fill();
                } else {
                    ctx.beginPath(); ctx.arc(x, y, p.r, 0, Math.PI * 2); ctx.fill();
                }
            }
            ctx.restore();
        }

        /* Boss / 任务 / 精英：不同特效区域表明存在 */
        drawZone(ctx, game) {
            const z = game.zone;
            if (!z) return;
            const pulse = 1 + Math.sin(this.time * 2.6) * 0.035;
            ctx.save();
            ctx.translate(z.x, z.y);
            ctx.fillStyle = z.type === 'boss' ? (z.color === '#ffb04f'
                ? 'rgba(255, 176, 79, 0.14)' : 'rgba(255, 93, 115, 0.14)')
                : z.type === 'quest' ? 'rgba(255, 190, 79, 0.15)' : 'rgba(181, 124, 255, 0.14)';
            ctx.beginPath(); ctx.arc(0, 0, z.r * pulse, 0, Math.PI * 2); ctx.fill();

            // 旋转符文双环
            ctx.save();
            ctx.rotate(this.time * (z.type === 'boss' ? 0.35 : 0.18));
            ctx.strokeStyle = z.color;
            ctx.lineWidth = 3;
            ctx.setLineDash(z.type === 'boss' ? [14, 10] : [8, 12]);
            ctx.beginPath(); ctx.arc(0, 0, z.r * 0.92, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
            ctx.lineWidth = 2;
            ctx.globalAlpha = 0.7;
            for (let i = 0; i < 8; ++i) {
                const a = (i / 8) * Math.PI * 2;
                ctx.save();
                ctx.translate(Math.cos(a) * z.r * 0.78, Math.sin(a) * z.r * 0.78);
                ctx.rotate(a + Math.PI / 2);
                ctx.fillStyle = z.color;
                ctx.font = 'bold 16px "Segoe UI Symbol", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(z.type === 'boss' ? '✦' : z.type === 'quest' ? '❖' : '★', 0, 0);
                ctx.restore();
            }
            ctx.restore();

            if (z.type === 'boss') {
                // 猩红火焰柱：明确提示 Boss 房
                for (let i = 0; i < 6; ++i) {
                    const a = (i / 6) * Math.PI * 2 + this.time * 0.25;
                    const px = Math.cos(a) * z.r * 1.02;
                    const py = Math.sin(a) * z.r * 1.02;
                    const fh = 20 + Math.sin(this.time * 7 + i) * 7;
                    ctx.shadowColor = z.color; ctx.shadowBlur = 16;
                    ctx.fillStyle = z.color === '#ffb04f'
                        ? 'rgba(255, 176, 79, 0.85)' : 'rgba(255, 93, 115, 0.85)';
                    ctx.beginPath();
                    ctx.moveTo(px - 7, py);
                    ctx.quadraticCurveTo(px, py - fh, px + 7, py);
                    ctx.closePath(); ctx.fill();
                }
                ctx.shadowBlur = 0;
            } else if (z.type === 'quest') {
                // 任务法阵：金色卷轴光柱
                for (let i = 0; i < 4; ++i) {
                    const a = (i / 4) * Math.PI * 2 - this.time * 0.2;
                    const px = Math.cos(a) * z.r * 0.85;
                    const py = Math.sin(a) * z.r * 0.85;
                    ctx.fillStyle = 'rgba(255, 213, 79, 0.75)';
                    ctx.beginPath(); ctx.arc(px, py, 5, 0, Math.PI * 2); ctx.fill();
                }
            }
            ctx.fillStyle = z.color;
            ctx.font = 'bold 15px "PingFang SC", "Microsoft YaHei", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(z.label, 0, -z.r - 14);
            if (z.type === 'boss' && game.inBossZone) {
                const warnAlpha = 0.65 + Math.sin(this.time * 9) * 0.3;
                ctx.strokeStyle = z.color;
                ctx.lineWidth = 5;
                ctx.globalAlpha = warnAlpha;
                ctx.setLineDash([18, 10]);
                ctx.beginPath(); ctx.arc(0, 0, z.r * pulse, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                ctx.globalAlpha = 1;
                ctx.fillStyle = '#e53950';
                ctx.font = 'bold 13px "PingFang SC", "Microsoft YaHei", sans-serif';
                ctx.fillText('⚠ 领域灼烧 · 角色承伤中', 0, -z.r - 34);
            }
            ctx.restore();
        }

        /* Boss 招式地面预警：0.65 秒红色半透明轮廓 + 虚线 + 渐强内圈填充 */
        drawBossTelegraph(ctx, game) {
            const b = game.boss;
            if (!b || !b.telegraph) return;
            const tg = b.telegraph;
            const prog = clamp(1 - tg.timer / tg.max, 0, 1);
            const alpha = 0.10 + prog * 0.24;
            const angle = tg.angle || 0;
            ctx.save();
            ctx.translate(b.x, b.y);
            ctx.fillStyle = 'rgba(255, 60, 92, ' + alpha + ')';
            ctx.strokeStyle = 'rgba(255, 70, 100, ' + (0.55 + prog * 0.4) + ')';
            ctx.lineWidth = 3;
            ctx.setLineDash([12, 8]);
            ctx.lineDashOffset = -this.time * 34;

            if (tg.pattern === 'ring') {
                const r = b.radius + 36 + prog * 210;
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.setLineDash([]);
                ctx.lineWidth = 1.6;
                ctx.beginPath(); ctx.arc(0, 0, b.radius + 36, 0, Math.PI * 2); ctx.stroke();
            } else if (tg.pattern === 'spiral') {
                ctx.rotate(this.time * 0.9);
                for (let i = 0; i < 6; ++i) {
                    const a = (i / 6) * Math.PI * 2;
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    ctx.arc(0, 0, 170 + prog * 35, a, a + Math.PI / 5);
                    ctx.closePath();
                    ctx.fill(); ctx.stroke();
                }
            } else if (tg.pattern === 'beam') {
                ctx.rotate(angle);
                const halfW = 26 + 14;
                ctx.fillRect(0, -halfW, 900, halfW * 2);
                ctx.strokeRect(0, -halfW, 900, halfW * 2);
                ctx.setLineDash([]);
                ctx.strokeStyle = 'rgba(255, 220, 220, ' + (0.5 + prog * 0.4) + ')';
                ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(900, 0); ctx.stroke();
            } else if (tg.pattern === 'shockwave') {
                const r = b.radius + prog * 280;
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
                ctx.setLineDash([]);
                ctx.lineWidth = 1.8;
                ctx.beginPath(); ctx.arc(0, 0, b.radius + 280, 0, Math.PI * 2); ctx.stroke();
            } else if (tg.pattern === 'charge') {
                ctx.rotate(angle);
                ctx.fillRect(0, -b.radius, 260, b.radius * 2);
                ctx.strokeRect(0, -b.radius, 260, b.radius * 2);
                ctx.setLineDash([]);
                ctx.beginPath();
                ctx.moveTo(230, -b.radius * 0.7); ctx.lineTo(270, 0);
                ctx.lineTo(230, b.radius * 0.7); ctx.stroke();
            } else {
                const r = b.radius + 30 + prog * 24;
                ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
            }
            ctx.restore();
        }

        /* 地面危险区：Boss 冲击波、友方震地波、太阳灼场 */
        drawHazards(ctx, game) {
            for (const h of game.hazards) {
                ctx.save();
                if (h.type === 'shockwave') {
                    ctx.strokeStyle = h.color || '#ff5d73';
                    ctx.lineWidth = h.friendly ? 6 : 8;
                    ctx.globalAlpha = 0.75;
                    ctx.shadowColor = h.color || '#ff5d73';
                    ctx.shadowBlur = 14;
                    ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.stroke();
                } else if (h.type === 'sun_field') {
                    const ember = h.element === 'fire';
                    ctx.fillStyle = ember ? 'rgba(255, 122, 89, 0.24)' : 'rgba(255, 190, 79, 0.2)';
                    ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = ember ? '#ff7a59' : '#ffbe4f';
                    ctx.lineWidth = 2.5;
                    ctx.setLineDash([10, 8]);
                    ctx.lineDashOffset = -this.time * 40;
                    ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, Math.PI * 2); ctx.stroke();
                    ctx.setLineDash([]);
                }
                ctx.restore();
            }
        }

        /* 闪避残影星屑：绘制 0.4 秒倒计时环，爆炸本体交由 blastArea 既有特效 */
        drawRelicFx(ctx, game) {
            for (const b of game.pendingBlasts || []) {
                if (!this.inView(b.x, b.y, 20, 40)) continue;
                ctx.save();
                const pulse = clamp(1 - (b.timeLeft || 0) / 0.4, 0, 1);
                ctx.translate(b.x, b.y);
                ctx.rotate(this.time * 4);
                ctx.fillStyle = b.color || '#b57cff';
                ctx.strokeStyle = '#352b52';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                for (let i = 0; i < 8; ++i) {
                    const a = i * Math.PI / 4;
                    const r = i % 2 === 0 ? 9 + pulse * 3 : 4;
                    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
                    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
                }
                ctx.closePath(); ctx.fill(); ctx.stroke();
                ctx.restore();
            }
        }

        drawObstacles(ctx, game) {
            game.obstacles.forEach((o, idx) => {
                const cx = o.x + o.w / 2;
                const cy = o.y + o.h / 2;
                const rx = o.w / 2;
                const ry = o.h / 2;
                let seed = (Math.round(cx * 13) ^ Math.round(cy * 31) ^ (idx * 7919)) >>> 0;
                const rnd = function () {
                    seed = (seed * 1664525 + 1013904223) >>> 0;
                    return seed / 4294967296;
                };
                const pts = [];
                const sides = 9;
                for (let i = 0; i < sides; ++i) {
                    const a = (i / sides) * Math.PI * 2;
                    const jitter = 0.84 + rnd() * 0.16;
                    pts.push({ x: cx + Math.cos(a) * rx * jitter, y: cy + Math.sin(a) * ry * jitter });
                }
                ctx.save();
                ctx.shadowColor = 'rgba(70, 62, 110, 0.25)';
                ctx.shadowBlur = 12;
                ctx.shadowOffsetY = 5;
                const g = ctx.createLinearGradient(o.x, o.y, o.x + o.w, o.y + o.h);
                g.addColorStop(0, '#b9c6e4');
                g.addColorStop(0.5, '#8fa3ca');
                g.addColorStop(1, '#6d7fa8');
                ctx.fillStyle = g;
                ctx.beginPath();
                pts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
                ctx.closePath(); ctx.fill();
                ctx.restore();
                ctx.strokeStyle = '#4a5678';
                ctx.lineWidth = 2.2;
                ctx.beginPath();
                pts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
                ctx.closePath(); ctx.stroke();

                // 卡通高光切面与苔藓
                ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
                ctx.beginPath();
                ctx.moveTo(pts[6].x, pts[6].y); ctx.lineTo(pts[7].x, pts[7].y);
                ctx.lineTo(pts[8].x, pts[8].y); ctx.lineTo(pts[0].x, pts[0].y);
                ctx.lineTo(cx - rx * 0.1, cy - ry * 0.15);
                ctx.closePath(); ctx.fill();
                ctx.fillStyle = 'rgba(136, 214, 148, 0.65)';
                ctx.beginPath();
                ctx.ellipse(cx + rx * 0.28, cy - ry * 0.32, rx * 0.18, ry * 0.1, 0.4, 0, Math.PI * 2);
                ctx.fill();
            });
        }

        drawPortals(ctx, game) {
            for (const portal of game.portals) {
                const info = SR.ROOM_TYPES[portal.type];
                const color = info.color;
                ctx.save();
                ctx.translate(portal.x, portal.y);
                const pulse = 1 + Math.sin(this.time * 3.2) * 0.07;
                ctx.shadowColor = color; ctx.shadowBlur = 24;
                ctx.strokeStyle = color; ctx.lineWidth = 3.5;
                ctx.beginPath(); ctx.arc(0, 0, portal.radius * pulse, 0, Math.PI * 2); ctx.stroke();
                ctx.globalAlpha = 0.28;
                ctx.fillStyle = color;
                ctx.beginPath(); ctx.arc(0, 0, portal.radius * 0.82, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
                ctx.rotate(this.time * 0.8);
                ctx.setLineDash([8, 10]); ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(0, 0, portal.radius * 0.62, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]); ctx.rotate(-this.time * 0.8);
                ctx.fillStyle = '#352b52';
                ctx.font = 'bold 26px "Segoe UI Symbol", sans-serif';
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.fillText(info.icon, 0, -2);
                ctx.font = 'bold 13px "PingFang SC", "Microsoft YaHei", sans-serif';
                ctx.fillStyle = color;
                ctx.fillText(info.name, 0, portal.radius + 20);
                ctx.restore();
            }
        }

        drawProps(ctx, game) {
            const p = game.props;
            if (p.chest) SR.Sprites.drawProp(ctx, p.chest, 'chest', this.time);
            if (p.scroll && !p.scroll.taken) SR.Sprites.drawProp(ctx, p.scroll, 'scroll', this.time);
            for (const b of p.braziers) SR.Sprites.drawProp(ctx, b, 'brazier', this.time);
            if (p.orbGoal) SR.Sprites.drawProp(ctx, p.orbGoal, 'orbGoal', this.time);
            if (p.orb) SR.Sprites.drawProp(ctx, p.orb, 'orb', this.time);
        }

        drawPickups(ctx, game) {
            for (const g of game.pickups) {
                if (!this.inView(g.x, g.y, 16, 40)) continue;
                const bob = Math.sin(this.time * 5 + g.x * 0.02) * 2.5;
                ctx.save();
                ctx.translate(g.x, g.y + bob);
                ctx.globalAlpha = 0.22;
                ctx.fillStyle = '#7bdff2';
                ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
                ctx.rotate(this.time * 1.6);
                ctx.shadowColor = '#7bdff2'; ctx.shadowBlur = 12;
                const grad = ctx.createLinearGradient(-7, -8, 7, 8);
                grad.addColorStop(0, '#dffaff'); grad.addColorStop(1, '#5cc8ff');
                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.moveTo(0, -9); ctx.lineTo(7, 0); ctx.lineTo(0, 9); ctx.lineTo(-7, 0);
                ctx.closePath(); ctx.fill();
                ctx.strokeStyle = '#352b52'; ctx.lineWidth = 1.3; ctx.stroke();
                ctx.fillStyle = '#ffffff';
                ctx.beginPath(); ctx.arc(-2, -3, 1.8, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
            }
        }

        drawEnemies(ctx, game) {
            for (const e of game.enemies) {
                if (e.hp <= 0) continue;
                // 视口剔除：60px 边距，光环精英按光环半径判定；Boss 单独绘制不受影响
                const reach = (e.isElite && e.affix === '光环')
                    ? Math.max(e.radius, C.enemies.elite.auraRadius || 180) : e.radius;
                if (!this.inView(e.x, e.y, reach, 60)) continue;
                if (e.isElite && e.affix === '光环') {
                    const r = C.enemies.elite.auraRadius || 180;
                    const pulse = 0.13 + 0.06 * Math.sin(this.time * 3.4);
                    ctx.save();
                    ctx.translate(e.x, e.y);
                    ctx.globalAlpha = pulse;
                    ctx.fillStyle = '#ffe58f';
                    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
                    ctx.globalAlpha = 0.55;
                    ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 2.2;
                    ctx.setLineDash([10, 8]);
                    ctx.lineDashOffset = -this.time * 24;
                    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.restore();
                }
                SR.Sprites.drawEnemy(ctx, e, this.time);
                ctx.save();
                ctx.translate(e.x, e.y);
                const bw = Math.max(30, e.radius * 2.3);
                const by = -e.radius - 22;
                ctx.fillStyle = 'rgba(43, 32, 73, 0.65)';
                ctx.fillRect(-bw / 2, by, bw, 6);
                ctx.fillStyle = e.isElite ? '#ffd54f' : '#6fe08a';
                ctx.fillRect(-bw / 2, by, bw * clamp(e.hp / e.maxHp, 0, 1), 6);
                ctx.strokeStyle = 'rgba(43,32,73,0.75)';
                ctx.lineWidth = 1;
                ctx.strokeRect(-bw / 2, by, bw, 6);
                let iconX = -18;
                for (const key of ['fire', 'ice', 'lightning']) {
                    if (e.status[key] > 0) {
                        SR.Sprites.drawElementGlyph(ctx, key, iconX, by - 10, 7.5);
                        iconX += 19;
                    }
                }
                if (e.status.acidStacks > 0) {
                    SR.Sprites.drawElementGlyph(ctx, 'acid', iconX, by - 10, 7.5);
                    ctx.font = 'bold 10px "PingFang SC", sans-serif';
                    ctx.fillStyle = '#2b2049';
                    ctx.fillText('×' + e.status.acidStacks, iconX + 8, by - 6);
                }
                if (e.isElite) {
                    ctx.font = 'bold 10px "PingFang SC", sans-serif';
                    ctx.fillStyle = '#a86be8'; ctx.textAlign = 'center';
                    ctx.fillText(e.affix, 0, e.radius + 16);
                }
                ctx.restore();
            }
        }

        drawBoss(ctx, boss) {
            SR.Sprites.drawBoss(ctx, boss, this.time);
            ctx.save();
            ctx.translate(boss.x, boss.y);
            let ix = -26;
            for (const key of ['fire', 'ice', 'lightning']) {
                if (boss.status[key] > 0) {
                    SR.Sprites.drawElementGlyph(ctx, key, ix, -boss.radius - 30, 10);
                    ix += 26;
                }
            }
            if (boss.status.acidStacks > 0) {
                SR.Sprites.drawElementGlyph(ctx, 'acid', ix, -boss.radius - 30, 10);
            }
            // 头顶常驻血条（场景内直接可见数值）
            const bw = Math.max(84, boss.radius * 3);
            const bh = 10;
            const by = -boss.radius - 54;
            ctx.fillStyle = 'rgba(38, 28, 62, 0.85)';
            ctx.fillRect(-bw / 2 - 2, by - 2, bw + 4, bh + 4);
            ctx.fillStyle = '#ff4d6d';
            ctx.fillRect(-bw / 2, by, bw * Math.max(0, boss.hp / boss.maxHp), bh);
            if (boss.maxShield > 0 && boss.shield > 0) {
                ctx.fillStyle = '#5cc8ff';
                ctx.fillRect(-bw / 2, by - 6, bw * Math.max(0, boss.shield / boss.maxShield), 4);
            }
            ctx.font = 'bold 10px "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = '#ffffff';
            ctx.fillText(Math.ceil(boss.hp) + ' / ' + boss.maxHp, 0, by + bh / 2 + 0.5);
            ctx.restore();
        }

        drawProjectiles(ctx, game) {
            for (const b of game.projectiles) {
                if (!this.inView(b.x, b.y, 28, 60)) continue;
                ctx.save();
                if (b.friendly) {
                    ctx.shadowColor = b.color; ctx.shadowBlur = 10;
                    ctx.fillStyle = b.color;
                    ctx.beginPath(); ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = '#352b52'; ctx.lineWidth = 1.2; ctx.stroke();
                    ctx.fillStyle = 'rgba(255,255,255,0.8)';
                    ctx.beginPath(); ctx.arc(b.x - b.radius * 0.28, b.y - b.radius * 0.28,
                        b.radius * 0.32, 0, Math.PI * 2); ctx.fill();
                } else {
                    if (b.vx !== undefined && b.vy !== undefined) {
                        const len = Math.hypot(b.vx, b.vy) || 1;
                        ctx.strokeStyle = b.color;
                        ctx.globalAlpha = 0.45;
                        ctx.lineWidth = b.radius * 1.1;
                        ctx.lineCap = 'round';
                        ctx.beginPath();
                        ctx.moveTo(b.x, b.y);
                        ctx.lineTo(b.x - b.vx / len * 22, b.y - b.vy / len * 22);
                        ctx.stroke();
                        ctx.globalAlpha = 1;
                    }
                    ctx.fillStyle = b.color;
                    ctx.shadowColor = b.color; ctx.shadowBlur = 10;
                    ctx.beginPath(); ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2); ctx.fill();
                    ctx.strokeStyle = '#352b52'; ctx.lineWidth = 1; ctx.stroke();
                }
                ctx.restore();
            }
        }

        /* 星体法师：落点预警圈 + 从敌人头顶坠落的发光星体 */
        drawMeteors(ctx, game) {
            for (const m of game.meteors) {
                ctx.save();
                const progress = clamp(1 - (m.ty - m.y) / 340, 0, 1);
                ctx.strokeStyle = 'rgba(181, 124, 255, ' + (0.35 + progress * 0.55) + ')';
                ctx.lineWidth = 2 + progress * 2;
                ctx.setLineDash([8, 6]);
                ctx.beginPath(); ctx.arc(m.tx, m.ty, m.blastRadius, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                ctx.strokeStyle = 'rgba(255, 255, 255, ' + (0.25 + progress * 0.5) + ')';
                ctx.lineWidth = 9;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(m.x, m.y - 58);
                ctx.lineTo(m.x, m.y);
                ctx.stroke();
                ctx.shadowColor = '#b57cff'; ctx.shadowBlur = 22;
                ctx.fillStyle = '#e5d6ff';
                ctx.strokeStyle = '#4b3678'; ctx.lineWidth = 2;
                ctx.beginPath();
                for (let i = 0; i < 10; ++i) {
                    const a = (i / 10) * Math.PI * 2 + this.time * 4;
                    const r = i % 2 === 0 ? m.radius : m.radius * 0.45;
                    const px = m.x + Math.cos(a) * r;
                    const py = m.y + Math.sin(a) * r;
                    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
                }
                ctx.closePath(); ctx.fill(); ctx.stroke();
                ctx.restore();
            }
        }

        drawEffects(ctx, game) {
            for (const x of game.fx) {
                const a = clamp(x.life / x.maxLife, 0, 1);
                ctx.save();
                ctx.globalAlpha = a;
                ctx.strokeStyle = x.color;
                ctx.shadowColor = x.color; ctx.shadowBlur = 14;
                if (x.type === 'arc') {
                    ctx.lineWidth = 10;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.arc(x.x, x.y, x.r * (1.1 - a * 0.2), x.angle - 1.15, x.angle + 1.15);
                    ctx.stroke();
                } else {
                    ctx.lineWidth = 3.5;
                    ctx.beginPath(); ctx.arc(x.x, x.y, x.r * (1.25 - a * 0.35), 0, Math.PI * 2); ctx.stroke();
                }
                ctx.restore();
            }
        }

        drawPlayer(ctx, game) {
            const p = game.player;
            if (game.manualMeleeMode() && game.phase === 'playing') {
                const a = p.aimAngle;
                const len = game.stats.attackRange * 0.62;
                ctx.save();
                ctx.strokeStyle = 'rgba(255, 110, 150, 0.9)';
                ctx.lineWidth = 3;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(p.x + Math.cos(a) * 22, p.y + Math.sin(a) * 22);
                ctx.lineTo(p.x + Math.cos(a) * len, p.y + Math.sin(a) * len);
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(p.x, p.y, len, a - 1.05, a + 1.05);
                ctx.setLineDash([6, 6]);
                ctx.lineWidth = 2;
                ctx.stroke();
                ctx.setLineDash([]);
                if (game.input.aim) {
                    const cx = game.input.aim.x;
                    const cy = game.input.aim.y;
                    ctx.strokeStyle = '#ff6e96';
                    ctx.lineWidth = 2;
                    ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.stroke();
                    ctx.beginPath();
                    ctx.moveTo(cx - 17, cy); ctx.lineTo(cx - 7, cy);
                    ctx.moveTo(cx + 7, cy); ctx.lineTo(cx + 17, cy);
                    ctx.moveTo(cx, cy - 17); ctx.lineTo(cx, cy - 7);
                    ctx.moveTo(cx, cy + 7); ctx.lineTo(cx, cy + 17);
                    ctx.stroke();
                }
                ctx.restore();
            }
            if (game.showRange && game.phase === 'playing') {
                ctx.save();
                ctx.strokeStyle = 'rgba(124, 216, 255, 0.35)';
                ctx.setLineDash([6, 8]); ctx.lineWidth = 1.4;
                ctx.beginPath(); ctx.arc(p.x, p.y, game.stats.attackRange, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                ctx.restore();
            }
            if (game.stats.magnet > 0) {
                const mr = game.magnetRadius || C.stats.magnetBaseRadius;
                ctx.save();
                ctx.globalAlpha = 0.22;
                ctx.strokeStyle = '#5cc8ff';
                ctx.lineWidth = 2;
                ctx.setLineDash([14, 12]);
                ctx.lineDashOffset = -this.time * 45;
                ctx.beginPath(); ctx.arc(p.x, p.y, Math.min(mr, 520), 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                ctx.globalAlpha = 1;
                ctx.strokeStyle = 'rgba(92, 200, 255, 0.85)';
                ctx.lineWidth = 3;
                ctx.setLineDash([10, 7]);
                ctx.lineDashOffset = -this.time * 70;
                ctx.beginPath(); ctx.arc(p.x, p.y, 44 + Math.sin(this.time * 6) * 4, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                ctx.font = 'bold 12px "PingFang SC", "Microsoft YaHei", sans-serif';
                ctx.textAlign = 'center';
                ctx.fillStyle = '#2a9df4';
                ctx.fillText('🧲 磁铁 ' + Math.ceil(game.stats.magnet) + 's', p.x, p.y - 50);
                ctx.restore();
            }
            ctx.save();
            if (p.invuln > 0 && Math.floor(this.time * 20) % 2 === 0) ctx.globalAlpha = 0.6;
            SR.Sprites.drawPlayer(ctx, p.x, p.y, game.character.id, p.aimAngle, this.time, {
                moving: p.moving, walk: p.walkTime, recoil: p.recoil, hitFlash: p.hitFlash,
            });
            if (p.invuln > 0) {
                ctx.globalAlpha = 0.55 + Math.sin(this.time * 12) * 0.25;
                ctx.strokeStyle = '#8ee6ff';
                ctx.lineWidth = 2.4;
                ctx.beginPath(); ctx.arc(p.x, p.y - 4, 24, 0, Math.PI * 2); ctx.stroke();
            }
            ctx.restore();
            // 已铭刻元素以清晰矢量徽记环绕角色，直观展示当前元素
            if (game.elements.length) {
                game.elements.forEach((el, i) => {
                    const a = this.time * 1.6 + (i / game.elements.length) * Math.PI * 2;
                    const ex = p.x + Math.cos(a) * 36;
                    const ey = p.y - 8 + Math.sin(a) * 18;
                    SR.Sprites.drawElementGlyph(ctx, el, ex, ey, 9);
                });
            }
        }

        drawFloats(ctx, game) {
            ctx.save();
            ctx.textAlign = 'center';
            ctx.font = 'bold 13px "PingFang SC", "Segoe UI", sans-serif';
            for (const f of game.floats) {
                if (!this.inView(f.x, f.y, 60, 40)) continue;
                ctx.globalAlpha = clamp(f.life / f.maxLife, 0, 1);
                ctx.lineWidth = 3;
                ctx.strokeStyle = 'rgba(53, 43, 82, 0.9)';
                ctx.strokeText(f.text, f.x, f.y);
                ctx.fillStyle = f.color;
                ctx.fillText(f.text, f.x, f.y);
            }
            ctx.restore();
        }

        drawVignette(ctx, game, w, h) {
            const hurt = game.player.hitFlash > 0;
            const lowHp = game.player.hp / game.player.maxHp < 0.3;
            if (hurt || lowHp) {
                const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.3, w / 2, h / 2, w * 0.75);
                grad.addColorStop(0, 'rgba(255,60,90,0)');
                grad.addColorStop(1, hurt ? 'rgba(255, 60, 90, 0.3)' : 'rgba(255, 60, 90, 0.12)');
                ctx.fillStyle = grad;
                ctx.fillRect(0, 0, w, h);
            }
            // 元素反应连击：0.25 秒衰减的屏幕边缘金色高光
            const flash = game.reactionFlash || 0;
            if (flash > 0) {
                const k = clamp(flash / C.elements.comboFlash, 0, 1);
                const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.22, w / 2, h / 2, w * 0.72);
                grad.addColorStop(0, 'rgba(255, 220, 130, 0)');
                grad.addColorStop(0.65, 'rgba(255, 210, 110, ' + (0.10 * k).toFixed(3) + ')');
                grad.addColorStop(1, 'rgba(255, 196, 92, ' + (0.42 * k).toFixed(3) + ')');
                ctx.fillStyle = grad;
                ctx.fillRect(0, 0, w, h);
            }
        }
    }

    SR.Renderer = Renderer;
})(window.SR);
