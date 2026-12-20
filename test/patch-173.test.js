'use strict';

// patch-173.js：1.7.3 的 ML2Scratch 修正、選單文字、用作品檔開啟（D-2026-0030）。
// Run: node --test test/patch-173.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-173-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-173.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});
const count = (needle) => out.split(needle).length - 1;
// 從 bundle 取出一個方法（大括號配對），變成可以直接呼叫的函式
// inMl2：別的擴充也有同名的方法時，只取 ML2Scratch 類別裡的那一個
const method = (key, params, inMl2) => {
    const head = `{key:"${key}",value:`;
    const from = inMl2 ? out.indexOf('get:function(){return"ml2scratch"}') : 0;
    assert.ok(from >= 0);
    const a = out.indexOf(head + 'function(' + params + ')', from);
    assert.ok(a > 0, head);
    if (!inMl2) assert.strictEqual(out.indexOf(head + 'function(' + params + ')', a + 1), -1, head + ' 應只有一處');
    let depth = 0; let b = out.indexOf('{', a + head.length);
    for (;; b++) { if (out[b] === '{') depth++; else if (out[b] === '}' && --depth === 0) break; }
    return new Function('return ' + out.slice(a + head.length, b + 1))();
};
const script = {};
const monitor = { thread: { updateMonitor: true } };

// 假的計時器：記下目前開著幾個
const withFakeTimers = (run) => {
    const real = { setInterval: global.setInterval, clearInterval: global.clearInterval, clearTimeout: global.clearTimeout };
    const live = new Set(); let next = 1;
    global.setInterval = () => { const id = next++; live.add(id); return id; };
    global.clearInterval = global.clearTimeout = (id) => { live.delete(id); };
    try { return run(live); } finally { Object.assign(global, real); }
};

test('「標籤數量1～10」：沒有資料一律回報 0（作品與監看框都一樣）', () => {
    for (let n = 1; n <= 10; n++) {
        const fn = method('getCountByLabel' + n, '');
        for (const caller of [script, monitor]) {
            assert.strictEqual(fn.call({ counts: null }, {}, caller), 0);
            assert.strictEqual(fn.call({ counts: { 石頭: 3 } }, {}, caller), 0, `標籤 ${n}：別的標籤有資料、這個沒有`);
            assert.strictEqual(fn.call({ counts: { [n]: 0 } }, {}, caller), 0);
            assert.strictEqual(fn.call({ counts: { [n]: 7 } }, {}, caller), 7);
        }
    }
});

test('「每隔[ ]秒標記一次」：關閉分類時只改間隔，不重新開始；開著時照新間隔重新計時', () => {
    withFakeTimers((live) => {
        const toggle = method('toggleClassification', 'e', true);
        const setInterval_ = method('setClassificationInterval', 'e', true);
        const ext = { interval: 1000, classify() {} };
        toggle.call(ext, { CLASSIFICATION_STATE: 'on' });
        assert.strictEqual(live.size, 1);
        setInterval_.call(ext, { CLASSIFICATION_INTERVAL: '0.5' });
        assert.strictEqual(ext.interval, 500);
        assert.strictEqual(live.size, 1, '開著：仍只有一個計時器');
        toggle.call(ext, { CLASSIFICATION_STATE: 'off' });
        assert.strictEqual(live.size, 0);
        setInterval_.call(ext, { CLASSIFICATION_INTERVAL: '0.2' });
        assert.strictEqual(ext.interval, 200);
        assert.strictEqual(live.size, 0, '關著：不該開計時器');
        toggle.call(ext, { CLASSIFICATION_STATE: 'on' });
        assert.strictEqual(live.size, 1);
        // 沒按過開關（預設開啟）時改間隔：照常計時
        const fresh = { interval: 1000, classify() {} };
        setInterval_.call(fresh, { CLASSIFICATION_INTERVAL: '0.5' });
        assert.strictEqual(live.size, 2);
    });
});

test('模型載完時：已經關閉分類就不開計時器', () => {
    assert.strictEqual(count('console.log("[featureExtractor] Model Loaded!"),o.__mlLoaded=!0,o.timer&&clearInterval(o.timer),o.__clsOff||(o.timer=setInterval('), 1);
});

test('換作品：設定回預設值、學習資料清掉', () => {
    assert.strictEqual(count('this.runtime.on("PROJECT_LOADED",(function(){o.__resetForProject()})),window.__ml2Ext=this,'), 1);
    withFakeTimers((live) => {
        const reset = method('__resetForProject', '');
        const camera = { tagName: 'VIDEO' };
        let cleared = 0;
        const old = global.setInterval(() => {}, 1);
        const ext = { timer: old, interval: 200, __clsOff: true, __mlLoaded: true, counts: { 1: 3 }, label: '2', when_received: true,
            when_received_arr: { 1: true, 石頭: true }, input: { tagName: 'CANVAS' }, classify() {},
            knnClassifier: { clearAllLabels() { cleared++; } }, runtime: { ioDevices: { video: { provider: { video: camera } } } } };
        reset.call(ext);
        assert.strictEqual(cleared, 1);
        assert.deepStrictEqual([ext.interval, ext.__clsOff, ext.counts, ext.label, ext.when_received], [1000, false, null, null, false]);
        assert.deepStrictEqual(ext.when_received_arr, { 1: false, 石頭: false });
        assert.strictEqual(ext.input, camera);
        assert.ok(!live.has(old) && live.size === 1 && live.has(ext.timer), '舊計時器清掉、照預設間隔重開一個');
        // 模型還沒載完：不開計時器（載完時會自己開）；清學習資料出錯也不影響其他設定
        const early = { timer: null, interval: 500, __clsOff: true, counts: {}, when_received_arr: {}, knnClassifier: { clearAllLabels() { throw new Error('x'); } },
            runtime: { ioDevices: { video: { provider: null } } }, input: camera };
        reset.call(early);
        assert.strictEqual(early.timer, null);
        assert.deepStrictEqual([early.interval, early.__clsOff, early.counts, early.input], [1000, false, null, camera]);
    });
});

test('「標籤」：還沒有辨識結果時，監看框拿到空字串（才會把作品檔裡存的舊值蓋掉），作品讀到的值不變', () => {
    const fn = method('getLabel', 'e,u');
    assert.strictEqual(fn.call({ label: null }, {}, monitor), '');
    assert.strictEqual(fn.call({ label: undefined }, {}, monitor), '');
    assert.strictEqual(fn.call({ label: null }, {}, script), null);
    assert.strictEqual(fn.call({ label: '3' }, {}, monitor), '3');
    assert.strictEqual(fn.call({ label: '3' }, {}, script), '3');
});

test('選單文字：載入專案、儲存專案；舊說法不再出現', () => {
    assert.strictEqual(count('"gui.sharedMessages.loadFromComputerTitle":"載入專案"'), 1);
    assert.strictEqual(count('"gui.menuBar.downloadToComputer":"儲存專案"'), 1);
    assert.strictEqual(count('作品已用「檔案 → 儲存專案」存好'), 1);
    assert.strictEqual(count('從你的電腦挑選'), 0);
    assert.strictEqual(count('下載到你的電腦'), 0);
});

test('用作品檔開啟：頁面提供 window.__openProjectFile，走和選單載入同一條路', () => {
    assert.strictEqual(count('window.__openProjectFile=function(b,n){return t.__openGiven(b,n)}'), 1);
    const open = method('__openGiven', 'b,n');
    const real = { confirm: global.confirm, FileReader: global.FileReader };
    global.FileReader = function () {}; global.z = { a: { replaceProjectWarning: {} } };   // bundle 裡的訊息表
    try {
        const make = (props) => { const calls = []; return { calls, props: Object.assign({ intl: { formatMessage: () => '是否取代現有專案？' }, requestProjectUpload: (s) => calls.push(s) }, props),
            onload() {}, removeFileObjects() { this.fileToUpload = null; } }; };
        const b64 = Buffer.from('PK-test').toString('base64');
        const loading = make({ loadingState: 'LOADING_VM_WITH_ID' });
        assert.strictEqual(open.call(loading, b64, 'a.sb3'), 'not-ready');
        const clean = make({ loadingState: 'SHOWING_WITHOUT_ID', projectChanged: false, isShowingWithoutId: true });
        global.confirm = () => { throw new Error('沒改過的作品不該問'); };
        assert.strictEqual(open.call(clean, b64, '我的作品.sb3'), 'ok');
        assert.deepStrictEqual(clean.calls, ['SHOWING_WITHOUT_ID']);
        assert.strictEqual(clean.fileToUpload.name, '我的作品.sb3');
        assert.strictEqual(clean.fileToUpload.size, 7);
        assert.strictEqual(open.call(clean, b64, 'b.sb3'), 'busy', '上一個還在載入');
        const changed = make({ loadingState: 'SHOWING_WITHOUT_ID', projectChanged: true, isShowingWithoutId: true });
        global.confirm = () => false;
        assert.strictEqual(open.call(changed, b64, 'c.sb3'), 'declined');
        assert.deepStrictEqual(changed.calls, []);
        global.confirm = () => true;
        assert.strictEqual(open.call(changed, b64, 'c.sb3'), 'ok');
    } finally { global.confirm = real.confirm; global.FileReader = real.FileReader; delete global.z; }
});

test('1.7.2 以前的修正都還在', () => {
    assert.strictEqual(count('{key:"getCountByLabel",value:function(e){return this.counts&&this.counts[e.LABEL]||0}}'), 1);
    assert.strictEqual(count('o.knnClassifier.addExample(f,String(e.LABEL)),o.updateCounts()'), 1);
    assert.strictEqual(count('{key:"getTopConfidenceLabel",value:function(e){var t;for(var o in e)e[o]>0&&(t=o);return t}}'), 1);
    assert.ok(out.startsWith('/*__autosave169__*/(function pageHelper()'));
});
