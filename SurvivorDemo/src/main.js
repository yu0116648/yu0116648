/* 启动与主循环 */
(function () {
    'use strict';

    window.addEventListener('DOMContentLoaded', function () {
        const app = new window.SR.App();
        window.__srApp = app;
        let last = performance.now();
        let hudAccumulator = 0;

        function frame(now) {
            const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
            last = now;
            if (app.game && !document.getElementById('game').classList.contains('hidden')) {
                app.game.update(dt);
                app.renderer.draw(app.game, dt);
                hudAccumulator += dt;
                if (hudAccumulator >= 0.08) {
                    hudAccumulator = 0;
                    if (!app.game.paused) app.syncHUD();
                }
            }
            requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    });
})();
