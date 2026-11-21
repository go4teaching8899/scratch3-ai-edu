/*
 * handpose（MediaPipe HandLandmarker，CPU）的背景執行緒（1.6.7 起，patch-168）。
 * 主頁面每次送一張攝影機畫面（ImageBitmap，轉移所有權），這裡辨識完回傳 21 點座標
 * （0..1 的比例，主頁面再乘上畫面寬高）。辨識不在主執行緒跑，Scratch 畫面就不會被卡住。
 *
 * 用一般（classic）worker 加動態 import()：MediaPipe 的 wasm 載入器在 worker 裡用 importScripts，
 * module worker 不支援 importScripts。
 *
 * 訊息：
 *   收 {type:'frame', id, bitmap}        → 回 {type:'result', id, lmks|null, ms, err?}
 *   啟動後回 {type:'ready', initMs} 或 {type:'error', message}
 */
'use strict';
(function () {
    var base = self.location.href.replace(/[^/]*$/, '');
    var lm = null;
    var clock = 0;
    var slow = 1;  // 只給 e2e 模擬慢電腦用（CDP 的 CPU 降速管不到 worker）；平常永遠是 1
    var t0 = performance.now();
    var ready = import(base + 'cdn/alt-models/tasks-vision/vision_bundle.mjs').then(function (tv) {
        return tv.FilesetResolver.forVisionTasks(base + 'cdn/alt-models/tasks-vision/wasm').then(function (fs) {
            return tv.HandLandmarker.createFromOptions(fs, {
                baseOptions: { modelAssetPath: base + 'cdn/alt-models/tasks-vision/hand_landmarker.task', delegate: 'CPU' },
                runningMode: 'VIDEO',
                numHands: 1,
            });
        });
    }).then(function (m) { lm = m; });
    ready.then(function () {
        self.postMessage({ type: 'ready', initMs: Math.round(performance.now() - t0) });
    }, function (e) {
        self.postMessage({ type: 'error', message: String(e && e.message || e) });
    });

    self.onmessage = function (ev) {
        var d = ev.data || {};
        if (d.type === 'test-slow') { slow = Math.max(1, Number(d.factor) || 1); return; }
        if (d.type !== 'frame') return;
        var bm = d.bitmap;
        ready.then(function () {
            var s = performance.now();
            var out = { type: 'result', id: d.id, lmks: null, ms: 0 };
            try {
                clock = Math.max(clock + 1, performance.now());
                var r = lm.detectForVideo(bm, clock);
                if (r && r.landmarks && r.landmarks[0]) {
                    out.lmks = r.landmarks[0].map(function (p) { return [p.x, p.y, p.z]; });
                }
            } catch (e) {
                out.err = String(e && e.message || e);
            }
            if (slow > 1) { var until = performance.now() + (slow - 1) * (performance.now() - s); while (performance.now() < until) { /* 模擬慢 CPU */ } }
            out.ms = performance.now() - s;
            try { bm.close(); } catch (e) { /* already closed */ }
            self.postMessage(out);
        }, function (e) {
            try { bm.close(); } catch (e2) { /* ignore */ }
            self.postMessage({ type: 'result', id: d.id, lmks: null, ms: 0, err: 'not ready: ' + (e && e.message || e) });
        });
    };
})();
