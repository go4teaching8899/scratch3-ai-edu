'use strict';

// patch-168.js（1.6.7 候選版）：handpose 改在背景執行緒辨識，失敗時退回主執行緒。
// Run: node --test test/patch-168.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-168-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-168.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});

const detectHandSrc = () => {
    const i = out.indexOf('detectHand=function(){');
    const j = out.indexOf(',this.runtime.ioDevices.video.enableVideo().then(this.detectHand)', i);
    return out.slice(i + 'detectHand='.length, j);
};

test('worker 建立一處、主執行緒後備路線原封保留、1.6.6 修正都在', () => {
    assert.strictEqual(out.split('new Worker("hand-worker.js")').length - 1, 1);
    assert.strictEqual(out.split('lm.detectForVideo(_v,_clock)').length - 1, 1);
    assert.ok(out.includes('var _main=function(){window.__hlmP=window.__hlmP||import('));
    assert.strictEqual(out.split('window.__camSkip(this,').length - 1, 3);
    assert.ok(out.includes('__skR.destroySkin(id)'));
    assert.ok(out.includes('n.forEach(vl),A.dispose(),'));
});

test('detectHand 語法正確，間隔規則同 1.6.6（至少等上一次辨識時間）', () => {
    const src = detectHandSrc();
    assert.doesNotThrow(() => new Function('o', 'return ' + src));
    assert.ok(src.includes('setTimeout(_step,_iv())'));
    assert.ok(src.includes('if(window.__handNoWorker||"undefined"==typeof Worker||"undefined"==typeof createImageBitmap)return void _main();'));
});

// 用假的 Worker／video／timer 實際跑一次 detectHand，看 worker 路線與後備路線。
function runDetect({ workerMode }) {
    const timers = [];
    const posted = [];
    const logs = [];
    let mainCalled = 0;
    class FakeWorker {
        constructor(url) {
            this.url = url;
            if (workerMode === 'throws') throw new Error('blocked');
            setImmediate(() => {
                if (workerMode === 'error') this.onerror && this.onerror({ message: 'load failed' });
                else this.onmessage && this.onmessage({ data: { type: 'ready', initMs: 5 } });
            });
        }
        postMessage(msg) {
            posted.push(msg);
            if (workerMode === 'silent') return;
            setImmediate(() => this.onmessage({ data: { type: 'result', id: msg.id, ms: 40,
                lmks: Array.from({ length: 21 }, () => [0.5, 0.25, 0.1]) } }));
        }
        terminate() {}
    }
    const video = { videoWidth: 640, videoHeight: 480, readyState: 4 };
    const o = { runtime: { ioDevices: { video: { provider: { video } } } } };
    const win = {};
    const ctx = {
        window: win, console: { log: (m) => logs.push(m), warn: (...a) => logs.push(a.join(' ')) },
        performance: { now: () => 0 },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        clearTimeout: () => {},
        createImageBitmap: () => Promise.resolve({ close() {} }),
        Worker: FakeWorker, Promise, Object, Math, Error, Array, setImmediate,
    };
    win.__waitVideoFrames = (v, cb) => cb();
    vm.createContext(ctx);
    const w0 = out.indexOf('(function(){var WP=');
    assert.ok(w0 >= 0, '找不到 worker 管理 helper');
    vm.runInContext(out.slice(w0, out.indexOf('})();\n', w0) + 5), ctx); // worker 管理（位置不固定，用開頭字串找）
    // __handWorker 定義在 window 上
    win.__handWorker = ctx.window.__handWorker;
    const detect = vm.runInContext('(function(o){return ' + detectHandSrc()
        .replace('window.__hlmP=window.__hlmP||import(', '(window.__mainCalled=(window.__mainCalled||0)+1,0)||window.__hlmP||import(') + '})', ctx)(o);
    ctx.window.__hlmP = { then() { return { catch() {} }; } };
    detect();
    return { o, win: ctx.window, timers, posted, logs, get mainCalled() { return ctx.window.__mainCalled || 0; } };
}
const flush = () => new Promise(r => setImmediate(r));
const runTimers = async (r, n) => { for (let k = 0; k < n; k++) { const t = r.timers.shift(); if (!t) break; t.fn(); for (let i = 0; i < 5; i++) await flush(); } };

test('worker 路線：送畫面、收 21 點、乘上畫面寬高、下一次固定等 33 ms', async () => {
    const r = runDetect({ workerMode: 'ok' });
    await runTimers(r, 1);                 // 150 ms 後開始
    for (let i = 0; i < 5; i++) await flush();
    assert.strictEqual(r.posted.length, 1, '送了一張畫面');
    assert.strictEqual(r.posted[0].type, 'frame');
    assert.strictEqual(JSON.stringify(r.o.landmarks[0]), "[320,120,64]");  // vm 另一個 realm 的陣列，比內容
    assert.strictEqual(r.mainCalled, 0, '沒有走主執行緒');
    assert.ok(r.timers.some(t => t.ms === 33), '下一次固定等 33 ms（辨識花 40 ms 也不加長）');
    assert.ok(!r.timers.some(t => t.ms === 40), '不再等辨識時間');
    assert.strictEqual(r.win.__handStats.mode, 'worker');
});

test('worker 建不起來或載入失敗 → 退回主執行緒', async () => {
    for (const mode of ['throws', 'error']) {
        const r = runDetect({ workerMode: mode });
        await runTimers(r, 1);
        for (let i = 0; i < 5; i++) await flush();
        assert.strictEqual(r.mainCalled, 1, mode + '：要走主執行緒');
        assert.strictEqual(r.win.__handNoWorker, true);
    }
});

test('worker 連續 3 張沒回應 → 退回主執行緒', async () => {
    const r = runDetect({ workerMode: 'silent' });
    await runTimers(r, 1);
    for (let i = 0; i < 5; i++) await flush();
    // 看門狗 5 秒 → 再送 → … 第 3 次逾時後改主執行緒
    for (let k = 0; k < 6 && r.mainCalled === 0; k++) await runTimers(r, 1);
    assert.strictEqual(r.posted.length, 3);
    assert.strictEqual(r.mainCalled, 1);
    assert.strictEqual(r.win.__handNoWorker, true);
});

test('hand-worker.js：一般 worker＋動態 import，測試用降速預設關閉', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app', 'hand-worker.js'), 'utf8');
    assert.ok(src.includes("import(base + 'cdn/alt-models/tasks-vision/vision_bundle.mjs')"));
    assert.ok(src.includes("delegate: 'CPU'"));
    assert.ok(/var slow = 1;/.test(src));
    assert.ok(src.includes('bm.close()'), '畫面用完要關');
    assert.doesNotThrow(() => new Function(src));
});

// ---- 存檔等待視窗（patch-168 第 4 節）----
// 假的 document／timer，實際跑前置 helper 與改過的 downloadProject。
function saveEnv() {
    const timers = []; let now = 0;
    const el = () => ({ style: {}, attrs: {}, children: [], parentNode: null,
        setAttribute(k, v) { this.attrs[k] = v; },
        appendChild(c) { c.parentNode = this; this.children.push(c); },
        removeChild(c) { this.children.splice(this.children.indexOf(c), 1); c.parentNode = null; },
        animate() {} });
    const body = el(); const listeners = []; const alerts = [];
    const document = { body, createElement: el,
        querySelector(q) { return this.confirmOpen && q === '[data-ask-confirm]' ? {} : null; },
        addEventListener(t, f) { listeners.push(f); },
        removeEventListener(t, f) { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); } };
    const window = {};
    const setTimeout_ = (fn, ms) => { const t = { fn, at: now + (ms || 0), dead: false }; timers.push(t); return t; };
    const clearTimeout_ = t => { if (t) t.dead = true; };
    const DateF = { now: () => now };
    const alert = m => alerts.push(m);
    const advance = async ms => {
        const end = now + ms;
        for (;;) {
            const next = timers.filter(t => !t.dead && t.at <= end).sort((a, b) => a.at - b.at)[0];
            if (!next) break;
            now = next.at; next.dead = true; next.fn();
            for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
        }
        now = end;
    };
    const names = ['window', 'document', 'setTimeout', 'clearTimeout', 'Date', 'alert', 'console'];
    const vals = [window, document, setTimeout_, clearTimeout_, DateF, alert, { error() {} }];
    const a = out.indexOf('(function(){if(typeof window==="undefined"||window.__saveWait)');
    new Function(...names, out.slice(a, out.indexOf('\n', a)))(...vals);
    const i = out.indexOf('{key:"downloadProject"'); const j = out.indexOf('{key:"render"', i);
    const hi = [];
    const method = new Function(...names, 'Hi', 'return [' + out.slice(i, j).replace(/,$/, '') + ']')(...vals, (n, b) => hi.push([n, b]))[0].value;
    const overlays = () => body.children.filter(c => 'data-save-wait' in c.attrs).length;
    return { window, document, body, listeners, alerts, hi, method, overlays, advance };
}

test('存檔等待視窗：helper 一份、downloadProject 一處、措辭來自 SAVE_TEXT', () => {
    assert.strictEqual(out.split('window.__saveWait=function').length - 1, 1);
    assert.strictEqual(out.split('window.__saveWait?window.__saveWait():null').length - 1, 1);
    assert.strictEqual(out.split('{key:"downloadProject"').length - 1, 1);
    assert.ok(out.includes('作品儲存中，請稍候…'));
    assert.ok(!out.includes('.saveProjectSb3().then((function(t){e.props.onSaveFinished&&e.props.onSaveFinished(),Hi('), '舊寫法要被換掉');
});

test('存檔：遮罩先出現再打包、重複按被忽略、打包完交給下載並關遮罩', async () => {
    const r = saveEnv();
    let calls = 0, finished = 0, resolve;
    const self = { props: { projectFilename: 'a.sb3', onSaveFinished: () => finished++,
        saveProjectSb3: () => { calls++; return new Promise(res => { resolve = res; }); } } };
    r.method.call(self);
    assert.strictEqual(r.overlays(), 1, '按下就有遮罩');
    assert.strictEqual(calls, 0, '遮罩畫出來之前還沒開始打包');
    assert.strictEqual(r.listeners.length, 1, '擋鍵盤');
    r.method.call(self); r.method.call(self);
    await r.advance(100);
    assert.strictEqual(calls, 1, '重複按只打包一次');
    assert.strictEqual(r.overlays(), 1);
    resolve('BLOB'); await r.advance(1);
    assert.deepStrictEqual(r.hi, [['a.sb3', 'BLOB']]);
    assert.strictEqual(finished, 1);
    assert.strictEqual(r.window.__saving, false);
    await r.advance(500);
    assert.strictEqual(r.overlays(), 0, '遮罩關掉');
    assert.strictEqual(r.listeners.length, 0, '鍵盤放開');
    r.method.call(self); await r.advance(100);
    assert.strictEqual(calls, 2, '存完可以再存');
});

// ---- 1.6.8 ----
test('存檔遮罩：平常擋所有按鍵；確認對話框開著時放行（Enter／Esc 要能操作確認框）', async () => {
    const r = saveEnv();
    const self = { props: { projectFilename: 'a.sb3', saveProjectSb3: () => new Promise(() => {}) } };
    r.method.call(self); await r.advance(100);
    assert.strictEqual(r.listeners.length, 1);
    const press = k => { const ev = { key: k, prevented: 0, stopped: 0, preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; } }; r.listeners[0](ev); return ev; };
    for (const k of ['Enter', 'Escape', 'Tab', 'a']) {
        const ev = press(k);
        assert.deepStrictEqual([ev.prevented, ev.stopped], [1, 1], k + ' 平常要被擋');
    }
    r.document.confirmOpen = true;
    for (const k of ['Enter', 'Escape', 'Tab', ' ']) {
        const ev = press(k);
        assert.deepStrictEqual([ev.prevented, ev.stopped], [0, 0], k + ' 確認框開著時要放行');
    }
    r.document.confirmOpen = false;
    assert.strictEqual(press('Enter').prevented, 1, '確認框關掉後恢復擋鍵');
    assert.strictEqual(out.split('bg.setAttribute("data-ask-confirm","")').length - 1, 1, '確認框的標記沒變');
});

test('存檔：onSaveFinished 丟例外 → 遮罩照樣關、__saving 歸零、檔案照樣交給下載、可再存', async () => {
    const r = saveEnv();
    let calls = 0;
    const self = { props: { projectFilename: 'a.sb3', onSaveFinished: () => { throw new Error('boom'); },
        saveProjectSb3: () => { calls++; return Promise.resolve('BLOB'); } } };
    r.method.call(self); await r.advance(100);
    assert.strictEqual(r.window.__saving, false, '__saving 歸零');
    assert.deepStrictEqual(r.hi, [['a.sb3', 'BLOB']], '檔案照樣下載');
    await r.advance(500);
    assert.strictEqual(r.overlays(), 0, '遮罩不會卡到 2 分鐘保險');
    assert.strictEqual(r.listeners.length, 0, '鍵盤放開');
    assert.deepStrictEqual(r.alerts, [], '不跳失敗提示');
    r.method.call(self); await r.advance(100);
    assert.strictEqual(calls, 2, '可以再存');
});

test('存檔：打包完先關遮罩再呼叫 onSaveFinished（順序）', async () => {
    const r = saveEnv();
    let savingAtCallback = null;
    const self = { props: { projectFilename: 'a.sb3', onSaveFinished: () => { savingAtCallback = r.window.__saving; },
        saveProjectSb3: () => Promise.resolve('BLOB') } };
    r.method.call(self); await r.advance(100);
    assert.strictEqual(savingAtCallback, false);
});

// main.js 的 waitForSaving：抽出原始碼，用假的視窗與假時鐘跑
function waitEnv() {
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    const a = src.indexOf('let pendingDownloads = 0;'); const b = src.indexOf('// Redirect remote CDN fetches', a);
    assert.ok(a > 0 && b > a, '找得到 waitForSaving 區塊');
    const timers = []; let now = 0;
    const setTimeout_ = (fn, ms) => { const t = { fn, at: now + (ms || 0), dead: false }; timers.push(t); return t; };
    const clearTimeout_ = t => { if (t) t.dead = true; };
    const advance = async ms => {
        const end = now + ms;
        for (;;) {
            for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
            const next = timers.filter(t => !t.dead && t.at <= end).sort((x, y) => x.at - y.at)[0];
            if (!next) break;
            now = next.at; next.dead = true; next.fn();
        }
        now = end;
    };
    const page = { saving: false, hang: false, asked: 0 };
    const wc = { isDestroyed: () => false, isCrashed: () => false,
        executeJavaScript(code) { page.asked++; assert.strictEqual(code, '!!window.__saving'); return page.hang ? new Promise(() => {}) : Promise.resolve(page.saving); } };
    const w = { isDestroyed: () => false, webContents: wc };
    const api = new Function('setTimeout', 'clearTimeout', 'Date', 'console',
        src.slice(a, b) + '\nreturn {waitForSaving:waitForSaving,set:function(n){pendingDownloads=n},finish:function(){pendingDownloads=Math.max(0,pendingDownloads-1);finishedDownloads++},max:SAVE_WAIT_MAX_MS,hardMax:SAVE_WAIT_HARD_MAX_MS,dead:SAVE_DEAD_MS,handoff:SAVE_HANDOFF_MS};')(setTimeout_, clearTimeout_, { now: () => now }, { log() {} });
    let resolvedAt = -1; let why = null;
    const start = () => { api.waitForSaving(w).then((v) => { resolvedAt = now; why = v; }); };
    return { api, page, w, wc, advance, start, at: () => resolvedAt, why: () => why };
}

test('main.js waitForSaving：沒在存檔 → 兩次輪詢（約 0.3 秒）就放行', async () => {
    const e = waitEnv(); e.start(); await e.advance(1000);
    assert.strictEqual(e.at(), 300);
    assert.strictEqual(e.page.asked, 2);
});

test('main.js waitForSaving：打包中等到 __saving 歸零、下載寫完才放行（中間的空檔不算）', async () => {
    const e = waitEnv(); e.page.saving = true; e.start();
    await e.advance(3000); assert.strictEqual(e.at(), -1, '打包中不放行');
    e.page.saving = false;                      // 打包完，will-download 還沒到
    await e.advance(250); assert.strictEqual(e.at(), -1, '只看到一次空閒不放行');
    e.api.set(1);                               // will-download 到了，檔案在寫
    await e.advance(5000); assert.strictEqual(e.at(), -1, '下載寫入中不放行');
    e.api.finish();                             // done
    await e.advance(1000);
    assert.ok(e.at() > 8250 && e.at() <= 8250 + 700, '寫完後 0.7 秒內放行：' + e.at());
    assert.strictEqual(e.why(), 'idle');
});

// ---- 1.6.8 第二輪：2（頁面已死）、3（打包完到 will-download 的空檔）、4（上限到期還有下載） ----
test('main.js waitForSaving：頁面卡死且沒在存檔、沒有下載 → 約 3 秒視為頁面已死就放行（不等 125 秒）', async () => {
    const e = waitEnv(); e.page.hang = true; e.start();
    await e.advance(2900); assert.strictEqual(e.at(), -1, '不到 3 秒不放行（短暫卡頓不算死）');
    await e.advance(700);
    assert.strictEqual(e.at(), 3000);
    assert.strictEqual(e.why(), 'page dead');
    assert.strictEqual(e.api.dead, 3000);
    assert.strictEqual(e.page.asked, 3, '3 次輪詢');
});

test('main.js waitForSaving：頁面短暫沒回應後恢復 → 不算死，照正常規則放行', async () => {
    const e = waitEnv(); e.page.hang = true; e.start();
    await e.advance(1500); e.page.hang = false;   // 1.5 秒時恢復（已送出的那次詢問在假頁面上不會回，2 秒那次才有回應）
    await e.advance(1500);
    assert.strictEqual(e.why(), 'idle');
    assert.ok(e.at() >= 2000 && e.at() <= 2400, String(e.at()));
});

test('main.js waitForSaving：頁面卡死但有下載還在寫 → 等到下載 done 才放行', async () => {
    const e = waitEnv(); e.page.hang = true; e.api.set(1); e.start();
    await e.advance(20000); assert.strictEqual(e.at(), -1, '檔案還在寫，頁面死了也要等');
    e.api.finish();
    await e.advance(1500);
    assert.ok(e.at() > 20000 && e.at() <= 21100, String(e.at()));
    assert.strictEqual(e.why(), 'page dead');
});

test('main.js waitForSaving：看過它在存檔之後頁面沒回應 → 當成還在打包，繼續等到 125 秒上限', async () => {
    const e = waitEnv(); e.page.saving = true; e.start();
    await e.advance(1000); e.page.hang = true;
    await e.advance(60000); assert.strictEqual(e.at(), -1, '存檔中卡住不可以 3 秒就關');
    await e.advance(64500);
    assert.strictEqual(e.at(), e.api.max);
    assert.strictEqual(e.api.max, 125000);
    assert.strictEqual(e.why(), 'max wait');
});

test('main.js waitForSaving：看過存檔 → __saving 變 false 後再等最多 3 秒給 will-download', async () => {
    // (a) will-download 在打包完 2 秒後才到：舊版 0.3 秒就放行，會切掉檔案
    let e = waitEnv(); e.page.saving = true; e.start();
    await e.advance(1000); e.page.saving = false;
    await e.advance(2000); assert.strictEqual(e.at(), -1, '打包完 2 秒內不放行');
    e.api.set(1);
    await e.advance(4000); assert.strictEqual(e.at(), -1, '下載在寫不放行');
    e.api.finish();
    await e.advance(1000);
    assert.ok(e.at() > 7000 && e.at() <= 7700, 'done 後 0.7 秒內放行：' + e.at());
    // (b) will-download 始終沒來（存檔失敗）：約 3 秒後放行
    e = waitEnv(); e.page.saving = true; e.start();
    await e.advance(1000); e.page.saving = false;
    await e.advance(2900); assert.strictEqual(e.at(), -1);
    await e.advance(1200);
    assert.ok(e.at() >= 1000 + e.api.handoff && e.at() <= 1000 + e.api.handoff + 900, String(e.at()));
    assert.strictEqual(e.api.handoff, 3000);
    // (c) 下載在兩次輪詢之間就開始又結束（小檔）：靠完成次數認出來，不必多等 3 秒
    e = waitEnv(); e.page.saving = true; e.start();
    await e.advance(1000); e.page.saving = false; e.api.set(1); e.api.finish();
    await e.advance(1000);
    assert.ok(e.at() > 1000 && e.at() <= 1700, String(e.at()));
});

test('main.js waitForSaving：125 秒上限到期時還有下載沒 done → 繼續等到 done；10 分鐘總上限防呆', async () => {
    // 系統存檔視窗開著（will-download 進來了、還沒選好位置）：頁面有回應、__saving 已 false
    let e = waitEnv(); e.api.set(1); e.start();
    await e.advance(126000); assert.strictEqual(e.at(), -1, '125 秒到了但下載沒 done，不可以結束');
    await e.advance(174000); assert.strictEqual(e.at(), -1);
    e.api.finish();                              // 使用者選好位置寫完，或按取消（cancelled 也是 done）
    await e.advance(1000);
    assert.ok(e.at() > 300000 && e.at() <= 300400, String(e.at()));
    assert.strictEqual(e.why(), 'max wait, download done');
    // 下載永遠不 done：10 分鐘一定放行
    e = waitEnv(); e.api.set(1); e.start();
    await e.advance(599000); assert.strictEqual(e.at(), -1);
    await e.advance(2000);
    assert.strictEqual(e.at(), e.api.hardMax);
    assert.strictEqual(e.api.hardMax, 600000);
    assert.strictEqual(e.why(), 'hard max wait');
    // 上限到期時沒有下載：照舊 125 秒放行
    e = waitEnv(); e.page.saving = true; e.start();
    await e.advance(126000);
    assert.strictEqual(e.at(), 125000);
});

test('main.js waitForSaving：視窗沒了或頁面當掉馬上放行', async () => {
    let e = waitEnv(); e.page.saving = true; e.start(); await e.advance(1000);
    e.w.isDestroyed = () => true; await e.advance(400);
    assert.ok(e.at() > 0 && e.at() <= 1400);
    e = waitEnv(); e.page.saving = true; e.start(); await e.advance(1000);
    e.wc.isCrashed = () => true; await e.advance(400);
    assert.ok(e.at() > 0 && e.at() <= 1400);
});

test('main.js：關閉確認後接 waitForSaving 再 gracefulExit；下載計數在 will-download／done', () => {
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    // 1.6.9：waitForSaving 之後先標記正常結束（autosave.json clean）再 gracefulExit(why)
    const w = src.indexOf('waitForSaving(win).then((why) => {');
    assert.ok(w > 0 && src.indexOf('waitForSaving(win).then(', w + 1) < 0, 'waitForSaving 之後才結束，恰好一處');
    const g = src.indexOf('gracefulExit(why);', w);
    assert.ok(g > w && g - w < 900, 'gracefulExit 接在 waitForSaving 的 then 裡');
    assert.ok(!/if \(ok\) gracefulExit\(\)/.test(src), '不可以確認後直接結束');
    assert.strictEqual(src.split('gracefulExit(').length - 1, 2, 'gracefulExit 只有定義一處＋waitForSaving 之後呼叫一處');
    assert.strictEqual(src.split('function gracefulExit(why)').length - 1, 1);
    assert.ok(src.includes("why === 'page dead' ? 1000 : 3000"), '頁面已死時 about:blank 的保險縮短');
    assert.strictEqual(src.split('finishedDownloads++').length - 1, 1, 'done 時累計完成次數');
    assert.strictEqual(src.split('pendingDownloads++').length - 1, 1);
    assert.strictEqual(src.split('pendingDownloads = Math.max(0, pendingDownloads - 1)').length - 1, 1);
    const i = src.indexOf("on('will-download'"); const j = src.indexOf("item.once('done'", i);
    assert.ok(src.indexOf('pendingDownloads++', i) < j, '計數在註冊 done 之前');
});

test('存檔：打包失敗或同步丟例外 → 關遮罩、提示再存一次、可重試', async () => {
    for (const mode of ['reject', 'throw']) {
        const r = saveEnv();
        const self = { props: { projectFilename: 'a.sb3',
            saveProjectSb3: () => { if (mode === 'throw') throw new Error('x'); return Promise.reject(new Error('x')); } } };
        r.method.call(self); await r.advance(600);
        assert.strictEqual(r.overlays(), 0, mode);
        assert.deepStrictEqual(r.alerts, ['儲存沒有完成，請再存一次。'], mode);
        assert.strictEqual(r.window.__saving, false, mode);
        assert.strictEqual(r.hi.length, 0, mode);
    }
});

test('存檔：打包 2 分鐘沒回來 → 放開畫面並提示；之後才回來的結果不再觸發下載', async () => {
    const r = saveEnv(); let resolve;
    const self = { props: { projectFilename: 'a.sb3', saveProjectSb3: () => new Promise(res => { resolve = res; }) } };
    r.method.call(self); await r.advance(119000);
    assert.strictEqual(r.overlays(), 1);
    await r.advance(2000);
    assert.strictEqual(r.overlays(), 0);
    assert.strictEqual(r.window.__saving, false);
    assert.strictEqual(r.alerts.length, 1);
    resolve('LATE'); await r.advance(10);
    assert.strictEqual(r.hi.length, 0);
});

test('__saveDone：寫完顯示檔名、中斷提示再存、取消不出聲', () => {
    const r = saveEnv();
    r.window.__saveDone('completed', '我的作品.sb3');
    r.window.__saveDone('cancelled', 'x.sb3');
    r.window.__saveDone('interrupted', 'x.sb3');
    assert.deepStrictEqual(r.alerts, ['已儲存：我的作品.sb3', '儲存沒有完成，請再存一次。']);
});

test('main.js：will-download 寫完才通知頁面，測試用環境變數可跳過系統存檔視窗', () => {
    const src = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
    assert.strictEqual(src.split("on('will-download'").length - 1, 1);
    assert.ok(src.includes("item.once('done'"));
    assert.ok(src.includes('window.__saveDone&&window.__saveDone('));
    assert.ok(src.includes('SCRATCH_E2E_DOWNLOAD_DIR'));
});

// ---- ML2Scratch 學習資料存讀修正（patch-168 第 5 節）----
// 實際跑改過的 uploadButtonClicked：假的 FileReader 直接把檔案內容餵進 onload，
// knnClassifier.load 用 bundle 裡 ml5 的同一套規則（用位置查 dataset[t].shape）。
const FAIL_MSG = '學習資料載入失敗：檔案內容不完整或不是學習資料檔。請確認選的是「下載學習資料」存下來的 .json 檔。';
function ml2Upload(fileText, { existing } = {}) {
    const alerts = [];
    const knn = { data: existing || null, cleared: 0,
        clearAllLabels() { this.cleared++; this.data = null; },
        load(n, cb) {   // 與 ml5 KNN load 相同的讀法
            return (async () => {
                const i = n.dataset, a = n.tensors;
                const labels = Object.keys(i).map(e => i[e].label);
                const r = a.map((e, t) => e ? { n: Object.keys(e).length, shape: i[t].shape } : null);
                this.data = { labels, r }; cb && cb();
            })();
        } };
    const self = { knnClassifier: knn, locale: 'zh-tw', counts: 0, updateCounts() { this.counts++; }, uploadDialog: { close() {} } };
    const input = { files: { length: 1, item: () => fileText }, value: 'x' };
    class FileReader { readAsText(t) { this.onload({ target: { result: t } }); this.onloadend && this.onloadend({}); } }
    const i = out.indexOf('{key:"uploadButtonClicked"'), j = out.indexOf(',{key:"classify"', i);
    const m = new Function('h', 'document', 'FileReader', 'alert', 'console', 'window', 'return [' + out.slice(i, j) + ']')(
        { uploaded: { 'zh-tw': '上傳完成。' } }, { getElementById: () => input }, FileReader, s => alerts.push(s), { log() {}, warn() {} }, {})[0].value;
    m.call(self);
    return { alerts, knn, self };
}
const cls = (rows, dim, label) => ({ shape: [rows, dim], dtype: 'float32', label });
const tens = n => Object.fromEntries(Array.from({ length: n }, (_, k) => [k, 0.5]));
const tick = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };

test('ML2 上傳：正常檔照舊載入並提示上傳完成', async () => {
    const r = ml2Upload(JSON.stringify({ dataset: { 0: cls(2, 256, '1'), 1: cls(3, 256, '2') }, tensors: [tens(512), tens(768)] }));
    await tick();
    assert.deepStrictEqual(r.alerts, ['上傳完成。']);
    assert.deepStrictEqual(r.knn.data.labels, ['1', '2']);
    assert.strictEqual(r.self.counts, 1);
});

test('ML2 上傳：編號有缺號的舊檔（重設過標籤）救得回來，標籤不會錯位', async () => {
    const r = ml2Upload(JSON.stringify({ dataset: { 1: cls(3, 256, '2'), 2: cls(3, 256, '3') }, tensors: [tens(768), tens(768)] }), { existing: { old: 1 } });
    await tick();
    assert.deepStrictEqual(r.alerts, ['上傳完成。']);
    assert.deepStrictEqual(r.knn.data.labels, ['2', '3']);
    assert.deepStrictEqual(r.knn.data.r.map(x => x.shape), [[3, 256], [3, 256]]);
    assert.strictEqual(r.knn.cleared, 1, '載入前先清空舊資料');
});

test('ML2 上傳：任一類別是 512 維 → 取消載入、現有資料不動', async () => {
    const r = ml2Upload(JSON.stringify({ dataset: { 0: cls(1, 256, '1'), 1: cls(1, 512, '2') }, tensors: [tens(256), tens(512)] }), { existing: { old: 1 } });
    await tick();
    assert.strictEqual(r.alerts.length, 1);
    assert.ok(r.alerts[0].includes('已取消載入'));
    assert.deepStrictEqual(r.knn.data, { old: 1 });
    assert.strictEqual(r.knn.cleared, 0);
});

test('ML2 上傳：不是 JSON、缺欄位、資料長度不對、空的 → 提示載入失敗、現有資料不動', async () => {
    const bad = ['這不是 json', '{"targets":[]}', JSON.stringify({ dataset: { 0: cls(2, 256, '1') }, tensors: [tens(100)] }),
        JSON.stringify({ dataset: {}, tensors: [] }), 'null'];
    for (const f of bad) {
        const r = ml2Upload(f, { existing: { old: 1 } });
        await tick();
        assert.deepStrictEqual(r.alerts, [FAIL_MSG], f.slice(0, 20));
        assert.deepStrictEqual(r.knn.data, { old: 1 }, f.slice(0, 20));
    }
});

test('ML2 下載：寫檔前把類別編號重排成 0…n-1（一處）', () => {
    assert.strictEqual(out.split('o=Object.keys(o).reduce((function(_a,_k,_j){return _a[_j]=o[_k],_a}),{}),n=Object.keys(o).map(').length - 1, 1);
});
