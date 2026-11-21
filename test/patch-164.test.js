'use strict';

// patch-164.js 的產物檢查：patch-163（主力基底＋HandLandmarker CPU）再加兩項修改：
// 節流預設 33ms、ML2Scratch 上傳不相容學習資料時 toast 並取消載入
// 。ML2Scratch 特徵擷取器與 facemesh 仍必須原封不動。
// Run: node --test test/patch-164.test.js（會真的跑一次 patch，約數秒）

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(os.tmpdir(), 'lib-164-under-test.js');

let out;
test.before(() => {
    execFileSync(process.execPath, [path.join(ROOT, 'patch-164.js'), OUT], { stdio: 'pipe' });
    out = fs.readFileSync(OUT, 'utf8');
});
test.after(() => { try { fs.unlinkSync(OUT); } catch (e) { /* ignore */ } });

const count = needle => out.split(needle).length - 1;
const detectHandBody = () => {
    const at = out.indexOf('this.detectHand=function(){');
    const end = out.indexOf('this.runtime.ioDevices.video.enableVideo().then(this.detectHand)', at);
    assert.ok(at > 0 && end > at, 'detectHand 區段找不到');
    return out.slice(at, end);
};

test('handpose 改走 HandLandmarker CPU，單一手', () => {
    const body = detectHandBody();
    assert.strictEqual(count('HandLandmarker.createFromOptions'), 1);
    assert.ok(body.includes('delegate:"CPU"'));
    assert.ok(body.includes('runningMode:"VIDEO",numHands:1'));
    assert.strictEqual(count('u.handpose('), 0, 'ml5 handpose 不該再被建立');
});

test('迴圈有序號（重新開啟只留最新一條）', () => {
    const body = detectHandBody();
    assert.ok(body.includes('o.__handSeq=(o.__handSeq||0)+1'));
    assert.ok(body.includes('o.__handSeq!==_seq'));
});

test('迴圈節流：predictInterval > __mlPredictInterval > 預設 33ms，不是寫死 33', () => {
    const body = detectHandBody();
    assert.ok(!body.includes('setTimeout(_step,33)'));
    assert.ok(body.includes('null!=window.__mlPredictInterval?window.__mlPredictInterval:33'));
    assert.ok(!body.includes('window.__mlPredictInterval:100'));
    assert.ok(body.includes('null!=o.handpose.predictInterval?o.handpose.predictInterval:'));
});

test('ML2Scratch 與 facemesh 原封不動', () => {
    assert.strictEqual(count('featureExtractor("MobileNet",(function(){console.log("[featureExtractor] Model Loaded!")'), 1);
    assert.strictEqual(count('mobilenet-v1-050'), 0);
    assert.strictEqual(count('u.facemesh('), 1);
});

test('ML2Scratch 載入守門：維度不符就警告並取消，不呼叫 load', () => {
    assert.strictEqual(count('e.knnClassifier.load(o,'), 1);
    assert.strictEqual(count('var o=JSON.parse(t.target.result);var _ds=o&&o.dataset'), 1);
    assert.ok(out.includes('__ml2FeatureDim'));
    assert.ok(out.includes('這份學習資料是舊實驗版（1.5.x）儲存的'));
    const g = out.indexOf('var _ds=o&&o.dataset');
    const seg = out.slice(g, out.indexOf('e.knnClassifier.load(o,', g));
    assert.ok(seg.includes('return}'), '不符時要 return');
    assert.ok(seg.includes('[ml2scratch] incompatible dataset'));
    assert.ok(seg.includes('typeof _F==="number"'), '只有真的讀到數字維度才擋，空資料集 {} 不能誤判');
});

test('ML2Scratch 守門行為：512 維擋下並 toast，256 維、空資料集、無 dataset 都放行', () => {
    const g = out.indexOf('var _ds=o&&o.dataset');
    const seg = out.slice(g, out.indexOf('e.knnClassifier.load(o,', g));
    // 把守門那段當函式跑：放行時走到最後回 "LOAD"，擋下時提早 return undefined
    const run = (o, win) => {
        const alerts = [];
        const warn = console.warn; console.warn = () => {};
        try {
            const fn = new Function('o', 'alert', 'window', seg + ';return "LOAD"');
            const r = fn(o, m => alerts.push(m), win || {});
            return { r, alerts };
        } finally { console.warn = warn; }
    };
    const ds = F => ({ dataset: { 0: { label: 'a', shape: [3, F], dtype: 'float32' } }, tensors: {} });
    assert.strictEqual(run(ds(256)).r, 'LOAD');
    assert.strictEqual(run({}).r, 'LOAD', '空物件不能被當成舊版');
    assert.strictEqual(run({ dataset: {}, tensors: {} }).r, 'LOAD', '沒有任何標籤的資料集要放行');
    assert.strictEqual(run(null).r, 'LOAD');
    const blocked = run(ds(512));
    assert.strictEqual(blocked.r, undefined);
    assert.strictEqual(blocked.alerts.length, 1);
    assert.ok(blocked.alerts[0].includes('已取消載入'));
    assert.strictEqual(run(ds(512), { __ml2FeatureDim: 512 }).r, 'LOAD', '__ml2FeatureDim 可覆寫期望維度');
});

test('共同基底的修補都在（toast、Sb3Compat、helpers、facemesh 節流）', () => {
    assert.ok(out.includes('data-ml-toast'));
    assert.ok(out.includes('root.Sb3Compat = factory()'));
    assert.ok(out.includes('window.__waitVideoFrames=function'));
    assert.ok(out.includes('this.emit("face",a),!this.video){e.next=12;break}return e.abrupt("return",function(_g)'));
});
