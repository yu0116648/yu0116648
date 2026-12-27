/* 二次元卡通角色 / 怪物 / Boss / 道具模型（矢量绘制 + 用户提供的贴纸怪物贴图） */
window.SR = window.SR || {};
(function (SR) {
    'use strict';

    const INK = '#251b3d';

    // 贴图怪物模型：普通怪与精英怪使用不同的贴纸，未加载完成时回退到矢量绘制
    const ART_KEYS = ['monster_slime', 'monster_cloud', 'monster_jelly', 'monster_ghost', 'monster_bee'];
    const ENEMY_ART = {
        slime: 'monster_slime', mini: 'monster_slime',
        archer: 'monster_bee', charger: 'monster_cloud',
    };
    const ELITE_ART = {
        slime: 'monster_jelly', mini: 'monster_jelly',
        archer: 'monster_ghost', charger: 'monster_ghost',
    };
    const art = {};
    let artRequested = false;
    function loadArt() {
        if (artRequested || typeof Image === 'undefined') return;
        artRequested = true;
        for (const key of ART_KEYS) {
            const img = new Image();
            img.onload = function () { art[key] = img; };
            img.src = 'assets/' + key + '.png';
        }
    }
    loadArt();
    function drawStickerEnemy(ctx, e) {
        const key = (e.isElite && ELITE_ART[e.type]) || ENEMY_ART[e.type];
        const img = key && art[key];
        if (!img || !img.width || !img.height) return false;
        const w = e.radius * 2.35;
        const h = w * (img.height / img.width);
        ctx.drawImage(img, -w / 2, -h * 0.62, w, h);
        return true;
    }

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
        ctx.lineWidth = lw || 2.2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();
    }

    function groundShadow(ctx, rx, ry, y) {
        ctx.fillStyle = 'rgba(52, 42, 82, 0.18)';
        ctx.beginPath();
        ctx.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
    }

    /* ---------- 粗描边赛璐璐贴纸风通用组件 ---------- */

    function celShadow(ctx, cx, cy, r, alpha) {
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
        ctx.fillStyle = 'rgba(36, 26, 61, ' + (alpha || 0.2) + ')';
        ctx.beginPath();
        ctx.ellipse(cx - r * 0.18, cy + r * 0.66, r * 1.25, r * 0.65, -0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    function gloss(ctx, x, y, rx, ry, rot) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
        ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || -0.45, 0, Math.PI * 2); ctx.fill();
    }

    function curvedHorn(ctx, x, y, dir, sc, fill, inner) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(dir, 1);
        ctx.beginPath();
        ctx.moveTo(-4.6 * sc, 3 * sc);
        ctx.bezierCurveTo(-9.4 * sc, -1.5 * sc, -9 * sc, -9 * sc, -5 * sc, -12 * sc);
        ctx.quadraticCurveTo(-3.6 * sc, -5.5 * sc, 3.8 * sc, 2.6 * sc);
        ctx.closePath();
        fillStroke(ctx, fill || '#7b4be0', 1.7 * Math.max(0.7, sc));
        ctx.fillStyle = inner || 'rgba(235, 175, 255, 0.75)';
        ctx.beginPath();
        ctx.moveTo(-3.2 * sc, 0.6 * sc);
        ctx.quadraticCurveTo(-6.6 * sc, -3.5 * sc, -5.3 * sc, -8.8 * sc);
        ctx.quadraticCurveTo(-3.4 * sc, -4.2 * sc, 0.2 * sc, 0.6 * sc);
        ctx.closePath(); ctx.fill();
        ctx.restore();
    }

    function bigCyclopsEye(ctx, x, y, r, iris) {
        ctx.save();
        ctx.translate(x, y);
        ctx.shadowColor = '#ffe14f'; ctx.shadowBlur = r * 0.75;
        ctx.fillStyle = '#ffe65b';
        ctx.beginPath(); ctx.arc(0, 0, r * 1.13, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        fillStroke(ctx, '#f2fbff', 1.5);
        ctx.fillStyle = iris || '#2f8fe6';
        ctx.beginPath(); ctx.arc(r * 0.05, r * 0.08, r * 0.54, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#142a5c';
        ctx.beginPath(); ctx.arc(r * 0.05, r * 0.08, r * 0.28, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(-r * 0.22, -r * 0.24, r * 0.23, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(r * 0.3, r * 0.32, r * 0.09, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }

    function fangGrin(ctx, x, y, w) {
        ctx.save();
        ctx.translate(x, y);
        ctx.beginPath();
        ctx.moveTo(-w / 2, -1);
        ctx.quadraticCurveTo(0, w * 0.66, w / 2, -1);
        ctx.quadraticCurveTo(0, w * 0.18, -w / 2, -1);
        ctx.closePath();
        fillStroke(ctx, '#3a1f45', 1.3);
        ctx.fillStyle = '#ff87b0';
        ctx.beginPath(); ctx.ellipse(0, w * 0.27, w * 0.22, w * 0.1, 0, 0, Math.PI * 2); ctx.fill();
        for (const fx of [-w * 0.29, w * 0.29]) {
            ctx.beginPath();
            ctx.moveTo(fx - w * 0.085, 0);
            ctx.lineTo(fx + w * 0.085, 0);
            ctx.lineTo(fx, w * 0.24);
            ctx.closePath();
            fillStroke(ctx, '#ffffff', 0.9);
        }
        ctx.restore();
    }

    function devilTail(ctx, x, y, sc, color, t) {
        ctx.save();
        ctx.translate(x, y);
        const sway = Math.sin(t * 5) * 1.4 * sc;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-8 * sc, 7 * sc, -17 * sc, 4 * sc + sway, -18 * sc, -6 * sc + sway);
        ctx.strokeStyle = INK; ctx.lineWidth = 3.0 * sc; ctx.lineCap = 'round'; ctx.stroke();
        ctx.strokeStyle = color; ctx.lineWidth = 1.7 * sc; ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-18 * sc, -6 * sc + sway);
        ctx.lineTo(-24 * sc, -13 * sc + sway);
        ctx.lineTo(-21.5 * sc, -2.5 * sc + sway);
        ctx.closePath();
        fillStroke(ctx, '#8b4be8', 1.2 * Math.max(0.7, sc));
        ctx.restore();
    }

    function skullStaff(ctx, x, y, sc) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(0.2);
        ctx.beginPath(); ctx.moveTo(0, 15 * sc); ctx.lineTo(0, -8 * sc);
        ctx.strokeStyle = INK; ctx.lineWidth = 3.8 * sc; ctx.lineCap = 'round'; ctx.stroke();
        ctx.strokeStyle = '#8b5a3c'; ctx.lineWidth = 2.1 * sc; ctx.stroke();
        ctx.beginPath(); ctx.arc(0, -13 * sc, 6.5 * sc, 0, Math.PI * 2);
        fillStroke(ctx, '#f4f0ff', 1.4 * Math.max(0.7, sc));
        rr(ctx, -3.4 * sc, -9 * sc, 6.8 * sc, 4.2 * sc, 1.2 * sc);
        fillStroke(ctx, '#f4f0ff', 1);
        for (const a of [-2.55, -1.95, -1.2, -0.58]) {
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * 5.8 * sc, -13 * sc + Math.sin(a) * 5.8 * sc);
            ctx.lineTo(Math.cos(a) * 9.8 * sc, -13 * sc + Math.sin(a) * 9.8 * sc);
            ctx.lineTo(Math.cos(a + 0.32) * 5.8 * sc, -13 * sc + Math.sin(a + 0.32) * 5.8 * sc);
            ctx.closePath(); fillStroke(ctx, '#8b4be8', 0.9);
        }
        ctx.shadowColor = '#d46bff'; ctx.shadowBlur = 7;
        for (const ex of [-2.5 * sc, 2.5 * sc]) {
            ctx.fillStyle = '#b44cff';
            ctx.beginPath(); ctx.arc(ex, -14 * sc, 1.75 * sc, 0, Math.PI * 2); ctx.fill();
        }
        ctx.shadowBlur = 0;
        ctx.restore();
    }

    function animeEyes(ctx, y, eyeColor, mood) {
        // 大眼睛 + 粗眼线 + 双高光 + 腮红，保证缩放下五官依旧清晰
        for (const ex of [-3.5, 3.5]) {
            ctx.fillStyle = '#241a3d';
            ctx.beginPath();
            ctx.ellipse(ex, y, 2.6, mood === 'angry' ? 2.8 : 3.5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = eyeColor || '#6aa8ff';
            ctx.beginPath();
            ctx.ellipse(ex, y + 0.5, 1.8, 2.3, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.beginPath(); ctx.arc(ex - 0.8, y - 1.2, 1.1, 0, Math.PI * 2); ctx.fill();
            ctx.beginPath(); ctx.arc(ex + 0.7, y + 1.3, 0.58, 0, Math.PI * 2); ctx.fill();
            // 粗上眼线
            ctx.strokeStyle = INK;
            ctx.lineWidth = 1.5;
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
        fillStroke(ctx, g, 2.0);
        celShadow(ctx, 0, 3, 12, 0.16);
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
        fillStroke(ctx, '#ffe3c9', 2.1);
        celShadow(ctx, 0, -13, 9.2, 0.13);
        gloss(ctx, -4.2, -17.2, 2.2, 1.2);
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

    /* 怪物：粗描边赛璐璐贴纸风，按与玩家的相对方向左右翻转 + 轻微俯仰 */
    function drawEnemy(ctx, e, t) {
        const right = Math.cos(e.facing || 0) >= 0;
        const tilt = Math.sin(e.facing || 0) * 0.06;
        const bob = Math.sin(t * 7 + e.x * 0.05) * 1.5;
        ctx.save();
        ctx.translate(e.x, e.y + bob);
        groundShadow(ctx, e.radius * 1.05, e.radius * 0.38, e.radius + 4 - bob);
        ctx.scale((right ? 1 : -1) * 1.4, 1.4);
        ctx.rotate(tilt);
        const s = e.radius / 12;
        const lw = 1.55 * Math.max(0.75, s);

        if (!drawStickerEnemy(ctx, e)) {
        if (e.type === 'slime' || e.type === 'mini') {
            // 独眼小恶魔：弯角 + 呆毛 + 发光大独眼 + 獠牙笑 + 恶魔尾巴
            devilTail(ctx, -9 * s, 6 * s, 0.72 * s, e.color, t);
            rr(ctx, -8 * s, 6.5 * s, 6.5 * s, 5.5 * s, 2.5 * s); fillStroke(ctx, e.color, lw * 0.8);
            rr(ctx, 2 * s, 6.5 * s, 6.5 * s, 5.5 * s, 2.5 * s); fillStroke(ctx, e.color, lw * 0.8);
            ctx.beginPath();
            ctx.moveTo(-11 * s, 4 * s);
            ctx.bezierCurveTo(-13 * s, -6 * s, -7 * s, -12 * s, 0, -12 * s);
            ctx.bezierCurveTo(7 * s, -12 * s, 13 * s, -6 * s, 11 * s, 4 * s);
            ctx.bezierCurveTo(11 * s, 10 * s, 6 * s, 11 * s, 0, 11 * s);
            ctx.bezierCurveTo(-6 * s, 11 * s, -11 * s, 10 * s, -11 * s, 4 * s);
            ctx.closePath();
            fillStroke(ctx, e.color, lw);
            celShadow(ctx, 0, -1 * s, 12.5 * s, 0.22);
            gloss(ctx, -6 * s, -7 * s, 3.4 * s, 1.7 * s);
            ctx.beginPath();
            ctx.moveTo(-5.5 * s, -11 * s);
            ctx.quadraticCurveTo(-3 * s, -17 * s, 2 * s, -18 * s);
            ctx.lineTo(0.5 * s, -14 * s); ctx.lineTo(6 * s, -16.5 * s);
            ctx.quadraticCurveTo(5 * s, -12 * s, 7 * s, -10.5 * s);
            ctx.closePath(); fillStroke(ctx, '#6b36cc', lw * 0.75);
            curvedHorn(ctx, -8 * s, -9 * s, -1, 0.85 * s, '#7b4be0');
            curvedHorn(ctx, 8 * s, -9 * s, 1, 0.85 * s, '#7b4be0');
            ctx.beginPath(); ctx.ellipse(10.5 * s, 2 * s, 3.2 * s, 4.5 * s, -0.4, 0, Math.PI * 2);
            fillStroke(ctx, e.color, lw * 0.75);
            bigCyclopsEye(ctx, 0.5 * s, -2.2 * s, 4.5 * s, '#2f8fe6');
            fangGrin(ctx, 0.5 * s, 4.3 * s, 12 * s);
        } else if (e.type === 'archer') {
            // 弓手哥布林：尖耳 + 兜帽 + 大眼坏笑 + 长弓
            ctx.beginPath();
            ctx.moveTo(-7 * s, -9 * s); ctx.lineTo(-13 * s, -12 * s); ctx.lineTo(-7 * s, -4 * s);
            ctx.closePath(); fillStroke(ctx, '#9de07a', lw * 0.8);
            ctx.beginPath();
            ctx.moveTo(7 * s, -9 * s); ctx.lineTo(13 * s, -12 * s); ctx.lineTo(7 * s, -4 * s);
            ctx.closePath(); fillStroke(ctx, '#9de07a', lw * 0.8);
            rr(ctx, -8 * s, 0, 16 * s, 10 * s, 4.5 * s); fillStroke(ctx, '#7ab85a', lw * 0.85);
            ctx.beginPath(); ctx.arc(0, -7 * s, 8.5 * s, 0, Math.PI * 2);
            fillStroke(ctx, '#a2e07a', lw);
            celShadow(ctx, 0, -7 * s, 8.5 * s, 0.2);
            ctx.beginPath();
            ctx.moveTo(-9 * s, -10 * s); ctx.quadraticCurveTo(0, -19 * s, 9 * s, -10 * s);
            ctx.quadraticCurveTo(0, -13 * s, -9 * s, -10 * s);
            ctx.closePath(); fillStroke(ctx, '#6b4f9e', lw * 0.8);
            ctx.save(); ctx.translate(0, -6.5 * s); ctx.scale(1.5 * s, 1.5 * s);
            animeEyes(ctx, 0, '#5cb85c', 'angry'); ctx.restore();
            fangGrin(ctx, 0, -1 * s, 8.5 * s);
            ctx.strokeStyle = INK; ctx.lineWidth = 3.2 * s;
            ctx.beginPath(); ctx.arc(10 * s, 1 * s, 7.5 * s, -1.0, 1.0); ctx.stroke();
            ctx.strokeStyle = '#a36b3f'; ctx.lineWidth = 1.7 * s;
            ctx.beginPath(); ctx.arc(10 * s, 1 * s, 7.5 * s, -1.0, 1.0); ctx.stroke();
            ctx.strokeStyle = '#fff2d0'; ctx.lineWidth = 1.1 * s;
            ctx.beginPath(); ctx.moveTo(14 * s, -5.3 * s); ctx.lineTo(14 * s, 7.3 * s); ctx.stroke();
        } else {
            // 尖角冲锋兽：大弯角 + 怒眉 + 獠牙 + 厚实身躯
            rr(ctx, -9 * s, 6 * s, 6.5 * s, 5.5 * s, 2 * s); fillStroke(ctx, '#d87a5a', lw * 0.8);
            rr(ctx, 2.5 * s, 6 * s, 6.5 * s, 5.5 * s, 2 * s); fillStroke(ctx, '#d87a5a', lw * 0.8);
            curvedHorn(ctx, -7 * s, -8 * s, -1, 1.1 * s, '#fff3d6', '#ffffff');
            curvedHorn(ctx, 7 * s, -8 * s, 1, 1.1 * s, '#fff3d6', '#ffffff');
            ctx.beginPath();
            ctx.moveTo(-11 * s, 5 * s);
            ctx.bezierCurveTo(-12 * s, -7 * s, -6 * s, -11 * s, 0, -11 * s);
            ctx.bezierCurveTo(6 * s, -11 * s, 12 * s, -7 * s, 11 * s, 5 * s);
            ctx.quadraticCurveTo(0, 10 * s, -11 * s, 5 * s);
            ctx.closePath(); fillStroke(ctx, e.color, lw);
            celShadow(ctx, 0, -1 * s, 11.5 * s, 0.24);
            gloss(ctx, -5 * s, -6 * s, 3 * s, 1.5 * s);
            ctx.save(); ctx.translate(0, -5.5 * s); ctx.scale(1.55 * s, 1.55 * s);
            animeEyes(ctx, 0, '#ff7043', 'angry'); ctx.restore();
            fangGrin(ctx, 0, 1.5 * s, 11 * s);
        }
        }

        if (e.isElite) {
            ctx.beginPath();
            ctx.moveTo(-7 * s, -15 * s); ctx.lineTo(-5 * s, -23 * s); ctx.lineTo(0, -18 * s);
            ctx.lineTo(5 * s, -23 * s); ctx.lineTo(7 * s, -15 * s);
            ctx.closePath(); fillStroke(ctx, '#ffd54f', lw * 0.7);
            ctx.fillStyle = '#ff5d73';
            ctx.beginPath(); ctx.arc(0, -17.5 * s, 1.6 * s, 0, Math.PI * 2); ctx.fill();
        }
        if (e.shield > 0) {
            ctx.save();
            ctx.globalAlpha = 0.2 + Math.sin(t * 7 + e.x) * 0.06;
            ctx.fillStyle = '#8ee6ff';
            ctx.beginPath(); ctx.arc(0, 0, e.radius + 7, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.9;
            ctx.strokeStyle = '#5cc8ff'; ctx.lineWidth = 2.4;
            ctx.beginPath(); ctx.arc(0, 0, e.radius + 7, 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = 0.7;
            ctx.beginPath(); ctx.arc(-e.radius * 0.35, -e.radius * 0.4,
                e.radius * 0.45, 1.05 * Math.PI, 1.65 * Math.PI); ctx.stroke();
            ctx.restore();
        }
        if (e.hitFlash > 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.65)';
            ctx.beginPath(); ctx.arc(0, -2, e.radius + 2, 0, Math.PI * 2); ctx.fill();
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

    /* Boss：粗描边赛璐璐贴纸风，独眼萨满 / 裂盾守卫 / 铁壁巫妖 / 星陨法核 */
    function drawBoss(ctx, b, t) {
        const right = Math.cos(b.facing || 0) >= 0;
        const tilt = Math.sin(b.facing || 0) * 0.05;
        const tp = b.template;
        const s = b.radius / 32;
        const lw = 2.0 * Math.max(0.8, s);
        ctx.save();
        ctx.translate(b.x, b.y + Math.sin(t * 4) * 2.2);
        groundShadow(ctx, 38 * s, 13 * s, b.radius + 7);
        ctx.scale((right ? 1 : -1) * 1.22, 1.22);
        ctx.rotate(tilt);

        // 阶段与狂暴状态光环：一阶段主题色，二阶段琥珀星轨，狂暴猩红旋转星屑
        const phase2 = (b.phase || 1) >= 2;
        const enraged = !!b.enraged;
        const auraColor = enraged ? '#ff4769' : phase2 ? '#ff9f43' : tp.color;
        ctx.save();
        ctx.globalAlpha = 0.32 + 0.16 * Math.sin(t * (enraged ? 8 : 3));
        ctx.strokeStyle = auraColor; ctx.lineWidth = enraged ? 4.6 : 3.4;
        ctx.shadowColor = auraColor; ctx.shadowBlur = enraged ? 18 : 8;
        ctx.beginPath(); ctx.arc(0, 0, b.radius + (enraged ? 19 : 15), 0, Math.PI * 2); ctx.stroke();
        if (phase2 || enraged) {
            ctx.rotate(t * (enraged ? 1.4 : 0.6));
            ctx.setLineDash([10, 12]); ctx.lineWidth = 2.6;
            ctx.beginPath(); ctx.arc(0, 0, b.radius + 28, 0, Math.PI * 2); ctx.stroke();
            ctx.setLineDash([]);
            for (let i = 0; i < 6; ++i) {
                const a = i * Math.PI / 3;
                drawStar(ctx, Math.cos(a) * (b.radius + 28), Math.sin(a) * (b.radius + 28),
                    enraged ? 6 : 4.5, 2);
                ctx.fillStyle = auraColor; ctx.fill();
            }
        }
        ctx.restore();

        const visual = tp.visual || 'cyclops';
        if (visual === 'cyclops' || visual === 'horned') {
            // 独眼小魔萨满 / 裂角狂兽：弯角 + 呆毛 + 大独眼 + 獠牙 + 尾巴 + 骷髅尖刺法杖
            devilTail(ctx, -21 * s, 14 * s, 1.25 * s, '#7d6cd6', t);
            rr(ctx, -16 * s, 14 * s, 11 * s, 9 * s, 4 * s); fillStroke(ctx, '#6b5bc4', lw * 0.85);
            rr(ctx, 5 * s, 14 * s, 11 * s, 9 * s, 4 * s); fillStroke(ctx, '#6b5bc4', lw * 0.85);
            ctx.beginPath();
            ctx.moveTo(-25 * s, 9 * s);
            ctx.bezierCurveTo(-28 * s, -10 * s, -15 * s, -27 * s, 0, -27 * s);
            ctx.bezierCurveTo(15 * s, -27 * s, 28 * s, -10 * s, 25 * s, 9 * s);
            ctx.bezierCurveTo(25 * s, 20 * s, 14 * s, 23 * s, 0, 23 * s);
            ctx.bezierCurveTo(-14 * s, 23 * s, -25 * s, 20 * s, -25 * s, 9 * s);
            ctx.closePath(); fillStroke(ctx, visual === 'horned' ? '#d96b4f' : '#7d6cd6', lw);
            celShadow(ctx, 0, -2 * s, 26 * s, 0.24);
            gloss(ctx, -13 * s, -16 * s, 6 * s, 3 * s);
            ctx.beginPath();
            ctx.moveTo(-11 * s, -25 * s);
            ctx.quadraticCurveTo(-6 * s, -36 * s, 4 * s, -38 * s);
            ctx.lineTo(1 * s, -30 * s); ctx.lineTo(13 * s, -35 * s);
            ctx.quadraticCurveTo(11 * s, -26 * s, 14 * s, -23 * s);
            ctx.closePath(); fillStroke(ctx, '#5a2bb8', lw * 0.8);
            const hornScale = visual === 'horned' ? 2.6 * s : 1.7 * s;
            const hornColor = visual === 'horned' ? '#f6e2b8' : '#8b4be8';
            curvedHorn(ctx, -18 * s, -20 * s, -1, hornScale, hornColor);
            curvedHorn(ctx, 18 * s, -20 * s, 1, hornScale, hornColor);
            ctx.beginPath(); ctx.ellipse(23 * s, 7 * s, 6 * s, 8 * s, -0.4, 0, Math.PI * 2);
            fillStroke(ctx, visual === 'horned' ? '#d96b4f' : '#7d6cd6', lw * 0.8);
            bigCyclopsEye(ctx, 1 * s, -6 * s, 10 * s, '#2f8fe6');
            fangGrin(ctx, 1 * s, 10 * s, 26 * s);
            skullStaff(ctx, 29 * s, 5 * s, 1.45 * s);
        } else if (visual === 'shield') {
            // 裂盾守卫：蓝色重甲独眼 + 大塔盾 + 弯角
            rr(ctx, -16 * s, 14 * s, 11 * s, 9 * s, 3 * s); fillStroke(ctx, '#3a76b8', lw * 0.8);
            rr(ctx, 5 * s, 14 * s, 11 * s, 9 * s, 3 * s); fillStroke(ctx, '#3a76b8', lw * 0.8);
            ctx.beginPath();
            ctx.moveTo(-24 * s, 12 * s); ctx.lineTo(-21 * s, -10 * s);
            ctx.quadraticCurveTo(0, -24 * s, 21 * s, -10 * s); ctx.lineTo(24 * s, 12 * s);
            ctx.quadraticCurveTo(0, 22 * s, -24 * s, 12 * s);
            ctx.closePath(); fillStroke(ctx, tp.color, lw);
            celShadow(ctx, 0, -1 * s, 24 * s, 0.22);
            gloss(ctx, -12 * s, -13 * s, 5 * s, 2.5 * s);
            curvedHorn(ctx, -17 * s, -14 * s, -1, 1.4 * s, '#8ad9ff', '#ffffff');
            curvedHorn(ctx, 17 * s, -14 * s, 1, 1.4 * s, '#8ad9ff', '#ffffff');
            bigCyclopsEye(ctx, 2 * s, -7 * s, 9 * s, '#1e88e5');
            fangGrin(ctx, 2 * s, 9 * s, 22 * s);
            ctx.save(); ctx.translate(-26 * s, 2 * s);
            ctx.beginPath();
            ctx.moveTo(-10 * s, -16 * s); ctx.lineTo(10 * s, -16 * s);
            ctx.lineTo(10 * s, 6 * s); ctx.quadraticCurveTo(0, 20 * s, -10 * s, 6 * s);
            ctx.closePath(); fillStroke(ctx, '#dce8ff', lw);
            ctx.fillStyle = '#5cc8ff'; drawStar(ctx, 0, -3 * s, 7 * s, 3 * s); ctx.fill();
            ctx.restore();
        } else if (visual === 'lich') {
            // 铁壁巫妖：尖刺冠骷髅 + 发光双眼 + 紫袍 + 骷髅法杖
            ctx.beginPath();
            ctx.moveTo(-22 * s, -2 * s); ctx.lineTo(-26 * s, 26 * s);
            ctx.lineTo(26 * s, 26 * s); ctx.lineTo(22 * s, -2 * s);
            ctx.closePath(); fillStroke(ctx, '#5c4a9e', lw);
            celShadow(ctx, 0, 8 * s, 26 * s, 0.24);
            ctx.beginPath(); ctx.arc(0, -14 * s, 18 * s, 0, Math.PI * 2);
            fillStroke(ctx, '#f2ecff', lw);
            celShadow(ctx, 0, -14 * s, 18 * s, 0.16);
            for (const a of [-2.6, -2.0, -1.57, -1.14, -0.54]) {
                ctx.beginPath();
                ctx.moveTo(Math.cos(a) * 17 * s, -14 * s + Math.sin(a) * 17 * s);
                ctx.lineTo(Math.cos(a) * 27 * s, -14 * s + Math.sin(a) * 27 * s);
                ctx.lineTo(Math.cos(a + 0.36) * 17 * s, -14 * s + Math.sin(a + 0.36) * 17 * s);
                ctx.closePath(); fillStroke(ctx, '#b44cff', lw * 0.7);
            }
            ctx.shadowColor = '#e46bff'; ctx.shadowBlur = 12;
            for (const ex of [-7 * s, 7 * s]) {
                ctx.fillStyle = '#d46bff';
                ctx.beginPath(); ctx.arc(ex, -15 * s, 4.2 * s, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = '#ffffff';
                ctx.beginPath(); ctx.arc(ex - 1 * s, -16 * s, 1.3 * s, 0, Math.PI * 2); ctx.fill();
            }
            ctx.shadowBlur = 0;
            fangGrin(ctx, 0, -2 * s, 16 * s);
            skullStaff(ctx, 27 * s, 5 * s, 1.5 * s);
        } else if (visual === 'goblin') {
            // 哥布林王：尖耳绿皮 + 兜帽 + 王冠 + 獠牙坏笑 + 弯弓
            ctx.beginPath();
            ctx.moveTo(-22 * s, -8 * s); ctx.lineTo(-40 * s, -20 * s);
            ctx.lineTo(-24 * s, 4 * s); ctx.closePath(); fillStroke(ctx, '#8fc76b', lw * 0.9);
            ctx.beginPath();
            ctx.moveTo(22 * s, -8 * s); ctx.lineTo(40 * s, -20 * s);
            ctx.lineTo(24 * s, 4 * s); ctx.closePath(); fillStroke(ctx, '#8fc76b', lw * 0.9);
            ctx.beginPath(); ctx.arc(0, -6 * s, 24 * s, 0, Math.PI * 2);
            fillStroke(ctx, '#8fc76b', lw);
            celShadow(ctx, 0, -4 * s, 24 * s, 0.22);
            gloss(ctx, -12 * s, -16 * s, 6 * s, 3 * s);
            ctx.beginPath();
            ctx.moveTo(-24 * s, -14 * s); ctx.quadraticCurveTo(0, -37 * s, 24 * s, -14 * s);
            ctx.quadraticCurveTo(0, -23 * s, -24 * s, -14 * s);
            ctx.closePath(); fillStroke(ctx, '#5a4a8c', lw * 0.85);
            for (const ex of [-8 * s, 8 * s]) {
                ctx.fillStyle = '#fff8e1';
                ctx.beginPath(); ctx.arc(ex, -7 * s, 6 * s, 0, Math.PI * 2);
                fillStroke(ctx, '#fff8e1', lw * 0.7);
                ctx.fillStyle = '#2b2049';
                ctx.beginPath(); ctx.arc(ex + 1.5 * s, -7 * s, 3 * s, 0, Math.PI * 2); ctx.fill();
            }
            fangGrin(ctx, 0, 9 * s, 24 * s);
            ctx.beginPath();
            ctx.moveTo(-12 * s, -26 * s); ctx.lineTo(-9 * s, -37 * s);
            ctx.lineTo(-3 * s, -30 * s); ctx.lineTo(2 * s, -39 * s);
            ctx.lineTo(8 * s, -30 * s); ctx.lineTo(13 * s, -36 * s);
            ctx.lineTo(14 * s, -25 * s); ctx.closePath();
            fillStroke(ctx, '#ffd54f', lw * 0.75);
            ctx.strokeStyle = '#5c3d2e'; ctx.lineWidth = 3 * s;
            ctx.beginPath(); ctx.arc(28 * s, 4 * s, 16 * s, -1.15, 1.15); ctx.stroke();
        } else {
            // 星陨法核：悬浮星核 + 发光独眼 + 环绕星屑
            for (let i = 0; i < 5; ++i) {
                const a = t * 1.1 + i * Math.PI * 2 / 5;
                ctx.save(); ctx.translate(Math.cos(a) * 36 * s, Math.sin(a) * 30 * s - 6 * s);
                drawStar(ctx, 0, 0, 5 * s, 2.2 * s); fillStroke(ctx, '#ffe082', 1.4);
                ctx.restore();
            }
            ctx.beginPath(); ctx.arc(0, -6 * s, 24 * s, 0, Math.PI * 2);
            fillStroke(ctx, tp.color || '#ff5d73', lw);
            celShadow(ctx, 0, -6 * s, 24 * s, 0.22);
            curvedHorn(ctx, -16 * s, -20 * s, -1, 1.3 * s, '#8b4be8');
            curvedHorn(ctx, 16 * s, -20 * s, 1, 1.3 * s, '#8b4be8');
            bigCyclopsEye(ctx, 0, -8 * s, 10 * s, '#ff7043');
            fangGrin(ctx, 0, 8 * s, 20 * s);
        }
        if (b.shield > 0 && b.brokenTimer <= 0) {
            ctx.save();
            ctx.globalAlpha = 0.45 + Math.sin(t * 8) * 0.12;
            ctx.strokeStyle = '#5cc8ff'; ctx.lineWidth = 3.4;
            ctx.shadowColor = '#5cc8ff'; ctx.shadowBlur = 16;
            ctx.beginPath(); ctx.arc(0, -2 * s, b.radius + 10 * s, 0, Math.PI * 2); ctx.stroke();
            ctx.globalAlpha = 0.13;
            ctx.fillStyle = '#8ee6ff'; ctx.fill();
            ctx.restore();
        }
        if (b.hitFlash > 0) {
            ctx.fillStyle = 'rgba(255,255,255,0.6)';
            ctx.beginPath(); ctx.arc(0, -8 * s, 26 * s, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }

    /* 局内道具：宝箱、卷轴、火盆、光球 */
    function drawProp(ctx, prop, kind, t) {
        ctx.save();
        ctx.translate(prop.x, prop.y);
        if (kind === 'chest') {
            const cursed = !!prop.cursed;
            if (cursed) {
                // 紫雾脉冲 + 紫红描边，与普通宝箱一眼区分
                const mist = 1 + Math.sin(t * 4.2) * 0.14;
                ctx.save();
                ctx.globalAlpha = 0.18 + Math.sin(t * 4.2) * 0.08;
                ctx.fillStyle = '#c44cff';
                ctx.shadowColor = '#d46bff'; ctx.shadowBlur = 22;
                ctx.beginPath(); ctx.ellipse(0, 2, 38 * mist, 26 * mist, 0, 0, Math.PI * 2); ctx.fill();
                ctx.restore();
                ctx.save();
                ctx.strokeStyle = '#d46bff'; ctx.lineWidth = 2.4;
                ctx.setLineDash([6, 6]); ctx.lineDashOffset = -t * 26;
                ctx.beginPath(); ctx.ellipse(0, 2, 34 * mist, 22 * mist, 0, 0, Math.PI * 2); ctx.stroke();
                ctx.setLineDash([]);
                ctx.restore();
            }
            groundShadow(ctx, 22, 7, 18);
            rr(ctx, -20, -8, 40, 24, 5);
            if (cursed) { ctx.fillStyle = '#5c2b78'; ctx.fill(); ctx.strokeStyle = '#ff5d9e'; ctx.lineWidth = 2.6; ctx.stroke(); }
            else fillStroke(ctx, prop.opened ? '#8c7ba8' : '#c98a4b', 2);
            ctx.beginPath();
            ctx.moveTo(-20, -8); ctx.quadraticCurveTo(0, -24, 20, -8);
            ctx.closePath();
            if (cursed) { ctx.fillStyle = '#7d3aa3'; ctx.fill(); ctx.strokeStyle = '#ff5d9e'; ctx.lineWidth = 2.6; ctx.stroke(); }
            else fillStroke(ctx, prop.opened ? '#9c8ab8' : '#e8ad64', 2);
            ctx.fillStyle = cursed ? '#e879ff' : '#ffd54f';
            rr(ctx, -4, -4, 8, 10, 2);
            if (cursed) { ctx.fillStyle = '#e879ff'; ctx.fill(); ctx.strokeStyle = '#ff5d9e'; ctx.lineWidth = 1.4; ctx.stroke(); }
            else fillStroke(ctx, '#ffd54f', 1.4);
            if (cursed) {
                ctx.font = 'bold 10px "PingFang SC", "Microsoft YaHei", sans-serif';
                ctx.textAlign = 'center';
                ctx.lineWidth = 3; ctx.strokeStyle = '#2b2049';
                const label = '诅咒宝箱（遗物 + / 怪潮 +30% ×' + SR.CONFIG.bonuses.curseWaveCount + '）';
                ctx.strokeText(label, 0, -32);
                ctx.fillStyle = '#f0b3ff'; ctx.fillText(label, 0, -32);
            }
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

    /* 与 Canvas 元素徽记同风格的自绘矢量小图标（深色粗描边 + 彩色圆盘 + 白色符号） */
    const GLYPH_FLAME = '<path d="M12 4.6 C16.8 10.2 15 16.6 12 18.6 C9 16.6 7.2 10.2 12 4.6 Z" fill="#fff" stroke="none"/>';
    const GLYPH_BOLT = '<path d="M13.7 3.4 L7.6 13 L11.2 13 L10 20.6 L16.4 10.8 L12.8 10.8 Z" fill="#fff" stroke="none"/>';
    const GLYPH_DROP = '<path d="M12 4.8 C16.4 10.6 12.4 17.4 12 17.4 C11.6 17.4 7.6 10.6 12 4.8 Z" fill="#fff" stroke="none"/>';
    const GLYPH_SNOW = '<path d="M6.2 6.2 L17.8 17.8 M6.2 17.8 L17.8 6.2 M12 4.6 L12 19.4"/>';

    function glyphSVG(kind, id) {
        let fill = SR.CONFIG.elements.colors[id] || '#a78bfa';
        let inner = '';
        if (kind === 'fusion') {
            const opt = SR.CONFIG.fusion.options.find(function (f) { return f.id === id; });
            if (opt) fill = opt.color;
            if (id === 'overload') {
                inner = GLYPH_BOLT +
                    '<circle cx="6" cy="7.2" r="1.5" fill="#fff" stroke="none"/>' +
                    '<circle cx="18" cy="16.6" r="1.3" fill="#fff" stroke="none"/>';
            } else if (id === 'shock_spread') {
                inner = GLYPH_BOLT +
                    '<circle cx="5.6" cy="8" r="1.4" fill="#fff" stroke="none"/>' +
                    '<circle cx="18.4" cy="8" r="1.4" fill="#fff" stroke="none"/>' +
                    '<circle cx="18.4" cy="16.4" r="1.4" fill="#fff" stroke="none"/>';
            } else if (id === 'corrosive_burn') {
                inner = GLYPH_FLAME +
                    '<circle cx="7.2" cy="15.4" r="1.3" fill="#fff" stroke="none"/>' +
                    '<circle cx="16.8" cy="14.6" r="1.5" fill="#fff" stroke="none"/>';
            } else {
                inner = GLYPH_SNOW + '<path d="M9 6.8 L11.4 10.2 L9.6 12.4 L12.4 16.8" stroke-width="1.5"/>';
            }
        } else if (id === 'fire') {
            inner = GLYPH_FLAME;
        } else if (id === 'ice') {
            inner = GLYPH_SNOW;
        } else if (id === 'lightning') {
            inner = GLYPH_BOLT;
        } else {
            inner = GLYPH_DROP + '<circle cx="16.4" cy="8.4" r="1.3" fill="#fff" stroke="none"/>';
        }
        return '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">' +
            '<circle cx="12" cy="12" r="10.4" fill="' + fill + '" stroke="#251b3d" stroke-width="2.2"/>' +
            '<g fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">' +
            inner + '</g></svg>';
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

    SR.SpriteArt = { keys: ART_KEYS, enemyArt: ENEMY_ART, eliteArt: ELITE_ART, loaded: art };
    SR.Sprites = {
        drawPlayer: drawPlayer,
        drawEnemy: drawEnemy,
        drawBoss: drawBoss,
        drawProp: drawProp,
        drawElementGlyph: drawElementGlyph,
        glyphSVG: glyphSVG,
        drawTurret: function () {},
    };
})(window.SR);
