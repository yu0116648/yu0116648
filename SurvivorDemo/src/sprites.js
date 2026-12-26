/* 二次元卡通角色 / 怪物 / Boss / 道具模型（AI 生成矢量绘制，无外部素材） */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const INK = '#2b2049';

    function rr(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + w, y, x + w, y + h, r);
        ctx.arcTo(x + w, y + h, x, y + h, r);
        ctx.arcTo(x, y + h, x, y, r);
        ctx.arcTo(x, y, x + w, y, r);
        ctx.closePath();
    }

    function fillStroke(ctx, fill, lw) {
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        ctx.strokeStyle = INK;
        ctx.lineWidth = lw || 2.3;
        ctx.lineJoin = 'round';
        ctx.stroke();
    }

    function groundShadow(ctx, rx, ry, y) {
        ctx.fillStyle = 'rgba(52, 42, 82, 0.18)';
        ctx.beginPath();
        ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    function animeEyes(ctx, y, eyeColor, mood) {
        // 大眼睛 + 粗眼线 + 双高光 + 腮红，保证缩放下五官依旧清晰
        for (const ex of [-3.5, 3.5]) {
            ctx.fillStyle = '#241a3d';
            ctx.beginPath();
            ctx.ellipse(ex, y, 2.25, mood === 'angry' ? 2.4 : 3.1, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = eyeColor || '#6aa8ff';
            ctx.beginPath();
            ctx.ellipse(ex, y + 0.5, 1.5, 2.0, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(ex - 0.7, y - 1.0, 0.95, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(ex + 0.6, y + 1.2, 0.5, 0, Math.PI * 2); ctx.fill();
            // 粗上眼线
            ctx.strokeStyle = INK;
            ctx.lineWidth = 1.2;
            ctx.beginPath(); ctx.arc(ex, y, 2.5, 1.12 * Math.PI, 1.88 * Math.PI); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255, 128, 160, 0.62)';
        ctx.beginPath(); ctx.ellipse(-6.6, y + 2.9, 2.0, 1.1, 0, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(6.6, y + 2.9, 2.0, 1.1, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        if (mood === 'angry') {
            ctx.moveTo(-5.8, y - 3.8); ctx.lineTo(-1.4, y - 2.3);
            ctx.moveTo(5.8, y - 3.8); ctx.lineTo(1.4, y - 2.3);
        } else {
            ctx.arc(0, y + 2.6, 2.2, 0.15 * Math.PI, 0.85 * Math.PI);
        }
        ctx.stroke();
    }

    const PALETTES = {
        reginald: { hair: '#9b8cff', hairDark: '#6d5bd6', robe: '#7e6ae6', robeDark: '#4f3fa8',
            trim: '#ffe082', cape: '#b5a8ff', eye: '#8c7cff', gem: '#c9b6ff', accent: '#9c88ff' },
        ludwig: { hair: '#e8f1ff', hairDark: '#b7cbe8', robe: '#5b9be8', robeDark: '#3363ad',
            trim: '#ffe082', cape: '#8ec5ff', eye: '#56a8ff', gem: '#b8dcff', accent: '#6fb8ff' },
        sun_mage: { hair: '#ffc15e', hairDark: '#e97d34', robe: '#ff9d52', robeDark: '#d95f2b',
            trim: '#fff3b0', cape: '#ffd27a', eye: '#ff9f43', gem: '#ffbe4f', accent: '#ffb84f' },
        moon_mage: { hair: '#d9ecff', hairDark: '#8fb8e8', robe: '#6fa8e8', robeDark: '#3f6eb5',
            trim: '#e3f2ff', cape: '#a7d8ff', eye: '#64c8ff', gem: '#89d6ff', accent: '#89d6ff' },
    };

    /* 玩家角色：Q版大头、大眼、亮色描边、职业帽子与武器 */
    function drawPlayer(ctx, x, y, charId, aimAngle, t, opts) {
        const o = opts || {};
        const p = PALETTES[charId] || PALETTES.reginald;
        const right = Math.cos(aimAngle || 0) >= 0;
        const moving = !!o.moving;
        const walk = o.walk || 0;
        const bob = Math.sin(t * 9 + walk * 0.5) * (moving ? 1.8 : 0.7);
        const stride = Math.sin(t * 11) * (moving ? 3.2 : 0);

        ctx.save();
        ctx.translate(x, y + bob);
        groundShadow(ctx, 17, 6, 18 - bob);
        ctx.scale((right ? 1 : -1) * 1.3, 1.3);
        // 轻微卡通倾斜
        ctx.rotate(Math.sin(t * 4) * 0.02 + (o.recoil || 0) * -0.06);

        // 小靴子
        ctx.fillStyle = '#4a3b6b';
        rr(ctx, -8 + stride, 9, 7, 6.5, 3); fillStroke(ctx, '#4a3b6b', 1.5);
        rr(ctx, 2 - stride, 9, 7, 6.5, 3); fillStroke(ctx, '#4a3b6b', 1.5);

        // 披风
        ctx.beginPath();
        ctx.moveTo(-6, -5);
        ctx.quadraticCurveTo(-18 - (moving ? 4 : 0), 2, -15 - (moving ? 5 : 0), 12);
        ctx.quadraticCurveTo(-10, 14, -4, 10);
        ctx.closePath();
        fillStroke(ctx, p.cape, 1.7);

        // 身体
        const g = ctx.createLinearGradient(0, -7, 0, 13);
        g.addColorStop(0, p.robe);
        g.addColorStop(1, p.robeDark);
        ctx.beginPath();
        ctx.moveTo(-8, -6); ctx.lineTo(8, -6);
        ctx.quadraticCurveTo(12, 4, 11, 12);
        ctx.quadraticCurveTo(0, 15, -11, 12);
        ctx.quadraticCurveTo(-12, 4, -8, -6);
        ctx.closePath();
        fillStroke(ctx, g, 1.8);
        // 领口与腰饰
        ctx.fillStyle = p.trim;
        ctx.beginPath();
        ctx.moveTo(-5, -6); ctx.lineTo(0, -1); ctx.lineTo(5, -6);
        ctx.closePath(); fillStroke(ctx, p.trim, 1.2);
        rr(ctx, -9, 3, 18, 3, 1.5); fillStroke(ctx, '#3b2f59', 1.2);
        ctx.beginPath(); ctx.arc(0, 4.5, 2.2, 0, Math.PI * 2);
        fillStroke(ctx, p.gem, 1.1);

        // 手臂
        ctx.beginPath();
        ctx.ellipse(9, 1, 3.2, 5.5, -0.35, 0, Math.PI * 2);
        fillStroke(ctx, p.robe, 1.5);

        // 大头（Q版比例）
        ctx.beginPath(); ctx.arc(0, -13, 9.2, 0, Math.PI * 2);
        fillStroke(ctx, '#ffe3c9', 1.9);
        // 后发
        ctx.fillStyle = p.hairDark;
        ctx.beginPath();
        ctx.arc(-2, -14, 9.5, Math.PI * 0.7, Math.PI * 1.95);
        ctx.lineTo(-10, -4); ctx.quadraticCurveTo(-13, -10, -10, -16);
        ctx.closePath(); fillStroke(ctx, p.hairDark, 1.5);
        // 刘海
        ctx.beginPath();
        ctx.moveTo(-9, -15);
        ctx.quadraticCurveTo(-8, -23, 0, -22.5);
        ctx.quadraticCurveTo(8, -23, 9, -15);
        ctx.lineTo(5, -17.5); ctx.lineTo(1.5, -14.5); ctx.lineTo(-2, -17.5); ctx.lineTo(-6, -14.5);
        ctx.closePath(); fillStroke(ctx, p.hair, 1.5);
        animeEyes(ctx, -12.2, p.eye, 'happy');

        // 职业特征
        drawCharacterHat(ctx, charId, p, t);
        drawCharacterWeapon(ctx, charId, p, t, o.recoil || 0);

        if (o.hitFlash > 0) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
            ctx.beginPath(); ctx.arc(0, -8, 16, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }

    function drawCharacterHat(ctx, charId, p, t) {
        if (charId === 'reginald') {
            // 星体巫师尖帽
            ctx.beginPath();
            ctx.moveTo(-12, -19); ctx.quadraticCurveTo(-2, -37, 6, -36);
            ctx.quadraticCurveTo(4, -27, 12, -19);
            ctx.closePath(); fillStroke(ctx, p.robeDark, 1.8);
            rr(ctx, -13, -20, 26, 3.5, 1.8); fillStroke(ctx, p.trim, 1.5);
            ctx.fillStyle = '#fff1a8';
            drawStar(ctx, 2, -28, 4.5, 2.0); ctx.fill();
        } else if (charId === 'ludwig') {
            // 骑士护额 + 银色肩甲
            rr(ctx, -9, -21, 18, 3.5, 1.5); fillStroke(ctx, '#dce8ff', 1.5);
            ctx.beginPath(); ctx.arc(0, -21, 2.6, 0, Math.PI * 2);
            fillStroke(ctx, '#6fb8ff', 1.1);
            ctx.beginPath(); ctx.ellipse(-8, -3, 5, 4, -0.3, 0, Math.PI * 2);
            fillStroke(ctx, '#dce8ff', 1.5);
        } else if (charId === 'sun_mage') {
            // 太阳光冠 + 双马尾
            for (let i = -2; i <= 2; ++i) {
                ctx.beginPath();
                ctx.moveTo(i * 4, -22); ctx.lineTo(i * 5, -29 + Math.abs(i) * 2);
                ctx.strokeStyle = p.trim; ctx.lineWidth = 2.2; ctx.stroke();
            }
            rr(ctx, -10, -22, 20, 3, 1.5); fillStroke(ctx, '#ffdf80', 1.4);
            ctx.beginPath(); ctx.arc(0, -21, 3.2, 0, Math.PI * 2);
            fillStroke(ctx, '#ffbe4f', 1.2);
        } else {
            // 月亮法师：月牙发饰 + 长发尾
            ctx.beginPath();
            ctx.moveTo(6, -24); ctx.arc(4, -22, 4, 0.3 * Math.PI, 1.7 * Math.PI);
            ctx.closePath(); fillStroke(ctx, '#ffeaa7', 1.2);
            ctx.beginPath();
            ctx.moveTo(-9, -17); ctx.quadraticCurveTo(-14, -6, -10 + Math.sin(t * 3) * 1.5, 4);
            ctx.lineTo(-5, -2); ctx.closePath();
            fillStroke(ctx, p.hair, 1.4);
        }
    }

    function drawCharacterWeapon(ctx, charId, p, t, recoil) {
        ctx.save();
        ctx.translate(11 - recoil * 2, 2);
        ctx.rotate(-0.22 - recoil * 0.35);
        if (charId === 'ludwig') {
            // 奥术阔剑
            ctx.fillStyle = '#9a7b56';
            rr(ctx, -2, -3, 4, 10, 1); fillStroke(ctx, '#9a7b56', 1.2);
            ctx.fillStyle = '#ffe082';
            rr(ctx, -7, -4, 14, 3, 1.2); fillStroke(ctx, '#ffe082', 1.2);
            ctx.beginPath();
            ctx.moveTo(-4, -4); ctx.lineTo(4, -4); ctx.lineTo(3, -28); ctx.lineTo(0, -33); ctx.lineTo(-3, -28);
            ctx.closePath(); fillStroke(ctx, '#d9ecff', 1.6);
        } else {
            // 法杖
            ctx.strokeStyle = '#7b5a46'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(0, 9); ctx.lineTo(0, -16); ctx.stroke();
            const gemColor = p.gem;
            ctx.shadowColor = gemColor; ctx.shadowBlur = 10;
            if (charId === 'sun_mage') {
                ctx.beginPath(); ctx.arc(0, -19, 5.2, 0, Math.PI * 2);
                fillStroke(ctx, '#ffbe4f', 1.4);
            } else if (charId === 'moon_mage') {
                ctx.beginPath(); ctx.arc(0, -19, 5, 0, Math.PI * 2);
                fillStroke(ctx, '#b8eaff', 1.4);
            } else {
                drawStar(ctx, 0, -19, 6, 2.8);
                fillStroke(ctx, gemColor, 1.4);
            }
            ctx.shadowBlur = 0;
        }
        ctx.restore();
    }

    function drawStar(ctx, cx, cy, outer, inner) {
        ctx.beginPath();
        for (let i = 0; i < 10; ++i) {
            const a = -Math.PI / 2 + i * Math.PI / 5;
            const r = i % 2 === 0 ? outer : inner;
            const x = cx + Math.cos(a) * r;
            const y = cy + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
    }

    /* 怪物：Q版可爱化，按与玩家的相对方向左右翻转 + 轻微俯仰 */
    function drawEnemy(ctx, e, t) {
        const right = Math.cos(e.facing || 0) >= 0;
        const tilt = Math.sin(e.facing || 0) * 0.06;
        const bob = Math.sin(t * 7 + e.x * 0.05) * 1.4;
        ctx.save();
        ctx.translate(e.x, e.y + bob);
        groundShadow(ctx, e.radius * 0.95, e.radius * 0.36, e.radius + 3 - bob);
        ctx.scale((right ? 1 : -1) * 1.16, 1.16);
        ctx.rotate(tilt);
        const s = e.radius / 12;

        if (e.type === 'slime' || e.type === 'mini') {
            ctx.beginPath();
            ctx.moveTo(-11 * s, 8 * s);
            ctx.quadraticCurveTo(-12 * s, -10 * s, 0, -11 * s);
            ctx.quadraticCurveTo(12 * s, -10 * s, 11 * s, 8 * s);
            ctx.quadraticCurveTo(0, 12 * s, -11 * s, 8 * s);
            ctx.closePath();
            fillStroke(ctx, e.color, 1.7);
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.beginPath(); ctx.ellipse(-4 * s, -5 * s, 3 * s, 1.8 * s, -0.5, 0, Math.PI * 2); ctx.fill();
            animeEyes(ctx, -1 * s, '#3e8fd6', e.isElite ? 'angry' : 'happy');
        } else if (e.type === 'archer') {
            // 弓手哥布林
            ctx.beginPath();
            ctx.moveTo(-7 * s, -8 * s); ctx.lineTo(-14 * s, -13 * s); ctx.lineTo(-8 * s, -4 * s);
            ctx.closePath(); fillStroke(ctx, '#8fd46b', 1.5);
            ctx.beginPath(); ctx.arc(0, -8 * s, 8 * s, 0, Math.PI * 2);
            fillStroke(ctx, '#a2e07a', 1.7);
            animeEyes(ctx, -7 * s, '#5cb85c', 'angry');
            rr(ctx, -6 * s, 1 * s, 12 * s, 9 * s, 4 * s); fillStroke(ctx, '#7ab85a', 1.6);
            ctx.strokeStyle = '#8b5e3c'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(9 * s, 1 * s, 7 * s, -0.9, 0.9); ctx.stroke();
        } else {
            // 尖角冲锋兽
            ctx.beginPath();
            ctx.moveTo(-8 * s, -8 * s); ctx.lineTo(-14 * s, -17 * s); ctx.lineTo(-3 * s, -11 * s);
            ctx.closePath(); fillStroke(ctx, '#fff3d6', 1.5);
            ctx.beginPath();
            ctx.moveTo(8 * s, -8 * s); ctx.lineTo(14 * s, -17 * s); ctx.lineTo(3 * s, -11 * s);
            ctx.closePath(); fillStroke(ctx, '#fff3d6', 1.5);
            ctx.beginPath(); ctx.ellipse(0, -6 * s, 9 * s, 8 * s, 0, 0, Math.PI * 2);
            fillStroke(ctx, e.color, 1.8);
            animeEyes(ctx, -6 * s, '#ff7043', 'angry');
            rr(ctx, -8 * s, 1 * s, 16 * s, 9 * s, 4 * s); fillStroke(ctx, '#f08b6a', 1.6);
        }

        if (e.isElite) {
            // 精英王冠
            ctx.beginPath();
            ctx.moveTo(-7 * s, -16 * s); ctx.lineTo(-5 * s, -22 * s); ctx.lineTo(0, -18 * s);
            ctx.lineTo(5 * s, -22 * s); ctx.lineTo(7 * s, -16 * s);
            ctx.closePath(); fillStroke(ctx, '#ffd54f', 1.3);
        }
        if (e.shield > 0) {
            ctx.strokeStyle = 'rgba(124, 216, 255, 0.9)'; ctx.lineWidth = 2.2;
            ctx.beginPath(); ctx.arc(0, 0, e.radius + 6, 0, Math.PI * 2); ctx.stroke();
        }
        if (e.hitFlash > 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.65)';
            ctx.beginPath(); ctx.arc(0, -2, e.radius, 0, Math.PI * 2); ctx.fill();
        }
        if (e.telegraphTimer > 0) {
            ctx.strokeStyle = '#ff5d73'; ctx.lineWidth = 2.5;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(Math.cos(e.facing) * 160, Math.sin(e.facing) * 160);
            ctx.stroke();
            ctx.setLineDash([]);
        }
        ctx.restore();
    }

    /* Boss：更大的卡通守卫 / 巫妖 / 法核 */
    function drawBoss(ctx, b, t) {
        const right = Math.cos(b.facing || 0) >= 0;
        const tilt = Math.sin(b.facing || 0) * 0.05;
        const tp = b.template;
        const s = b.radius / 32;
        ctx.save();
        ctx.translate(b.x, b.y + Math.sin(t * 4) * 2);
        groundShadow(ctx, 36 * s, 13 * s, b.radius + 6);
        ctx.scale((right ? 1 : -1) * 1.12, 1.12);
        ctx.rotate(tilt);

        // 光环
        ctx.save();
        ctx.globalAlpha = 0.35 + 0.15 * Math.sin(t * 3);
        ctx.strokeStyle = tp.color; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, b.radius + 14, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.moveTo(-22 * s, -4 * s); ctx.lineTo(22 * s, -4 * s);
        ctx.lineTo(26 * s, 26 * s); ctx.lineTo(-26 * s, 26 * s);
        ctx.closePath(); fillStroke(ctx, tp.color, 2.4);
        ctx.beginPath(); ctx.arc(0, -14 * s, 18 * s, 0, Math.PI * 2);
        fillStroke(ctx, '#ffe3c9', 2.4);

        // 皇冠 / 角
        ctx.beginPath();
        ctx.moveTo(-16 * s, -27 * s); ctx.lineTo(-11 * s, -38 * s); ctx.lineTo(0, -31 * s);
        ctx.lineTo(11 * s, -38 * s); ctx.lineTo(16 * s, -27 * s);
        ctx.closePath(); fillStroke(ctx, '#ffd54f', 2);
        for (const ex of [-6 * s, 6 * s]) {
            ctx.fillStyle = '#2c2345';
            ctx.beginPath(); ctx.ellipse(ex, -14 * s, 3 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ff5d73';
            ctx.beginPath(); ctx.arc(ex, -14.6 * s, 1.4 * s, 0, Math.PI * 2); ctx.fill();
        }
        ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
        ctx.beginPath(); ctx.arc(0, -6 * s, 5 * s, 1.1 * Math.PI, 1.9 * Math.PI); ctx.stroke();
        if (b.hitFlash > 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.6)';
            ctx.beginPath(); ctx.arc(0, -8 * s, 24 * s, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }

    /* 局内道具：宝箱、卷轴、火盆、光球 */
    function drawProp(ctx, prop, kind, t) {
        ctx.save();
        ctx.translate(prop.x, prop.y);
        if (kind === 'chest') {
            groundShadow(ctx, 22, 7, 18);
            rr(ctx, -20, -8, 40, 24, 5); fillStroke(ctx, prop.opened ? '#8c7ba8' : '#c98a4b', 2);
            ctx.beginPath();
            ctx.moveTo(-20, -8); ctx.quadraticCurveTo(0, -24, 20, -8);
            ctx.closePath(); fillStroke(ctx, prop.opened ? '#9c8ab8' : '#e8ad64', 2);
            ctx.fillStyle = '#ffd54f';
            rr(ctx, -4, -4, 8, 10, 2); fillStroke(ctx, '#ffd54f', 1.4);
        } else if (kind === 'scroll') {
            const bob = Math.sin(t * 4) * 3;
            ctx.translate(0, bob);
            rr(ctx, -11, -13, 22, 26, 4); fillStroke(ctx, '#fff4d9', 1.8);
            ctx.fillStyle = '#e07a5f';
            rr(ctx, -13, -15, 26, 4, 2); fillStroke(ctx, '#e07a5f', 1.3);
            rr(ctx, -13, 11, 26, 4, 2); fillStroke(ctx, '#e07a5f', 1.3);
            ctx.fillStyle = '#9b8cff';
            ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText('✦', 0, 4);
        } else if (kind === 'brazier') {
            groundShadow(ctx, 16, 6, 15);
            rr(ctx, -10, -2, 20, 16, 3); fillStroke(ctx, '#7a6a9c', 1.8);
            if (prop.lit) {
                ctx.shadowColor = '#ffbe4f'; ctx.shadowBlur = 16;
                ctx.beginPath();
                ctx.moveTo(0, -24 - Math.sin(t * 9) * 3);
                ctx.quadraticCurveTo(10, -10, 0, -2);
                ctx.quadraticCurveTo(-10, -10, 0, -24);
                fillStroke(ctx, '#ffbe4f', 1.3);
            } else {
                ctx.fillStyle = '#4a3f66';
                ctx.beginPath(); ctx.ellipse(0, -3, 10, 4, 0, 0, Math.PI * 2); ctx.fill();
            }
        } else if (kind === 'orb') {
            ctx.shadowColor = '#89d6ff'; ctx.shadowBlur = 18;
            ctx.beginPath(); ctx.arc(0, 0, prop.radius || 18, 0, Math.PI * 2);
            fillStroke(ctx, '#b8eaff', 2);
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(-5, -5, 4, 0, Math.PI * 2); ctx.fill();
        } else if (kind === 'orbGoal') {
            ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 3;
            ctx.setLineDash([8, 6]);
            ctx.beginPath(); ctx.arc(0, 0, prop.radius || 40, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(255, 213, 79, 0.16)';
            ctx.beginPath(); ctx.arc(0, 0, prop.radius || 40, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }

    /* 清晰矢量元素徽记：火 / 冰 / 雷 / 酸，取代难以辨认的小 emoji */
    function drawElementGlyph(ctx, key, x, y, size) {
        const color = SR.CONFIG.elements.colors[key] || '#a78bfa';
        ctx.save();
        ctx.translate(x, y);
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        ctx.fillStyle = color;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, size, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.3, size * 0.16);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        const k = size / 10;
        if (key === 'fire') {
            ctx.beginPath();
            ctx.moveTo(0, -6 * k);
            ctx.quadraticCurveTo(4.5 * k, -1 * k, 2.5 * k, 4.5 * k);
            ctx.quadraticCurveTo(0, 7 * k, -2.5 * k, 4.5 * k);
            ctx.quadraticCurveTo(-4.5 * k, -1 * k, 0, -6 * k);
            ctx.closePath(); ctx.fill();
        } else if (key === 'ice') {
            for (let i = 0; i < 3; ++i) {
                const a = (i / 3) * Math.PI;
                ctx.beginPath();
                ctx.moveTo(-Math.cos(a) * 5.5 * k, -Math.sin(a) * 5.5 * k);
                ctx.lineTo(Math.cos(a) * 5.5 * k, Math.sin(a) * 5.5 * k);
                ctx.stroke();
            }
        } else if (key === 'lightning') {
            ctx.beginPath();
            ctx.moveTo(1.2 * k, -6.5 * k);
            ctx.lineTo(-3.6 * k, 0.8 * k);
            ctx.lineTo(-0.2 * k, 0.8 * k);
            ctx.lineTo(-1.6 * k, 6.5 * k);
            ctx.lineTo(3.8 * k, -1.2 * k);
            ctx.lineTo(0.4 * k, -1.2 * k);
            ctx.closePath(); ctx.fill();
        } else {
            ctx.beginPath();
            ctx.moveTo(0, -6 * k);
            ctx.quadraticCurveTo(5 * k, 0.5 * k, 0, 5.5 * k);
            ctx.quadraticCurveTo(-5 * k, 0.5 * k, 0, -6 * k);
            ctx.closePath(); ctx.fill();
        }
        ctx.restore();
    }

    SR.Sprites = {
        drawPlayer: drawPlayer,
        drawEnemy: drawEnemy,
        drawBoss: drawBoss,
        drawProp: drawProp,
        drawElementGlyph: drawElementGlyph,
        drawTurret: function () {},
    };
})(window.SR);
