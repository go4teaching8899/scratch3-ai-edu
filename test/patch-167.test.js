'use strict';

// patch-167.js 的產物檢查：換作品時釋放舊造型的 skin。
// Run: node --test test/patch-167.test.js（會真的跑一次 patch，約十秒）

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-167-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-167.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});

const disposeFn = () => {
    const at = out.indexOf('key:"dispose",value:function(){this.stopAll(),this.targets.forEach(');
    assert.ok(at >= 0);
    return out.slice(at + 'key:"dispose",value:'.length, out.indexOf('}},{key:"addTarget"', at) + 1);
};

test('runtime.dispose 在拆角色之後釋放造型 skin，且只有一處', () => {
    assert.strictEqual(out.split('__skR.destroySkin(id)').length - 1, 1);
    const f = disposeFn();
    assert.ok(f.indexOf('this.targets.map(this.disposeTarget,this)') < f.indexOf('__skR.destroySkin(id)'), '先拆 drawable 再釋放 skin');
});

test('實際執行：舊造型 skin 被釋放、非造型 skin 與重複 id 不出錯', () => {
    const body = disposeFn();
    const destroyed = [];
    const renderer = { _allSkins: { 1: {}, 2: {}, 3: {}, 9: {} }, destroySkin(id) { destroyed.push(id); delete this._allSkins[id]; } };
    const sprite = { costumes: [{ skinId: 1 }, { skinId: 2 }, { skinId: 2 }] };
    const stage = { isOriginal: true, sprite: { costumes: [{ skinId: 3 }, { skinId: null }] }, deleteMonitors() {}, dispose() {} };
    const orig = { isOriginal: true, sprite, deleteMonitors() {}, dispose() {} };
    const clone = { isOriginal: false, sprite, dispose() {} };
    const rt = {
        renderer, targets: [stage, orig, clone], _ioDevices: null,
        stopAll() {}, emit() {},
        disposeTarget(t) { this.targets = this.targets.filter(x => x !== t); },
        ioDevices: { clock: { resetProjectTimer() {} }, cloud: { clear() {} } },
        hasCloudData() { return false; },
        _initializeAddCloudVariable() {}, _initializeRemoveCloudVariable() {},
    };
    // 函式尾段會呼叫 bundle 內部的 B()／V()，這裡給替身
    const fn = new Function('B', 'V', 't', 'return ' + body)(() => ({}), () => ({}), { RUNTIME_DISPOSED: 'x', HAS_CLOUD_DATA_UPDATE: 'y' });
    fn.call(rt);
    assert.deepStrictEqual(destroyed.sort(), [1, 2, 3]);
    assert.ok(renderer._allSkins[9], '不是造型的 skin（攝影機、畫筆、泡泡）不動');
    assert.strictEqual(rt.targets.length, 0);
});

test('沒有 renderer 時不出錯', () => {
    const body = disposeFn();
    const rt = { renderer: null, targets: [], stopAll() {}, emit() {}, disposeTarget() {},
        ioDevices: { clock: { resetProjectTimer() {} }, cloud: { clear() {} } }, hasCloudData() { return false; },
        _initializeAddCloudVariable() {}, _initializeRemoveCloudVariable() {} };
    const fn = new Function('B', 'V', 't', 'return ' + body)(() => ({}), () => ({}), {});
    assert.doesNotThrow(() => fn.call(rt));
});

const camSkip = () => {
    const at = out.indexOf('(function(){window.__camSkip=');
    assert.ok(at === 0 || at > 0);
    const src = out.slice(at, out.indexOf('})();\n', at) + 5);
    const win = {};
    new Function('window', 'performance', src)(win, { now: () => camSkip.now });
    return win.__camSkip;
};
camSkip.now = 0;

test('開啟攝影機防重入：三個擴充各一處，handpose／facemesh 記下接上的畫面', () => {
    assert.strictEqual(out.split('window.__camSkip(this,').length - 1, 3);
    assert.ok(out.includes('detectHand=function(){var _v=o.runtime.ioDevices.video.provider.video;o.video=_v;o.__camVid=_v;'));
    assert.ok(out.includes('detectFace=function(){var _v=o.runtime.ioDevices.video.provider.video;o.video=_v,o.__camVid=_v,'));
    assert.ok(out.includes('t.__camVid=i&&"VIDEO"===i.tagName?i:null;'));
});

test('__camSkip：第一次照常開、接上後只改翻轉、關掉或換畫面就重接', () => {
    const skip = camSkip();
    const vidA = { id: 'A' }, vidB = { id: 'B' };
    const track = { readyState: 'live' };
    const io = { mirror: true, provider: { enabled: false, video: null, _track: null } };
    const x = { runtime: { ioDevices: { video: io } } };
    camSkip.now = 1000;
    assert.strictEqual(skip(x, 'on'), false, '攝影機還沒開 → 照常');
    io.provider.enabled = true;
    camSkip.now = 1030;
    assert.strictEqual(skip(x, 'on'), true, '剛開始接（10 秒內）→ 不重接');
    io.provider.video = vidA; io.provider._track = track; x.__camVid = vidA;  // detect 接上了
    camSkip.now = 20000;
    assert.strictEqual(skip(x, 'on-flipped'), true, '已接上 → 不重接');
    assert.strictEqual(io.mirror, false, '但翻轉要更新');
    assert.strictEqual(skip(x, 'on'), true);
    assert.strictEqual(io.mirror, true);
    io.provider.video = vidB;  // 被別的積木關掉又重開，換了新畫面
    assert.strictEqual(skip(x, 'on'), false, '換了畫面 → 重接');
    x.__camVid = vidB;
    track.readyState = 'ended';
    assert.strictEqual(skip(x, 'on'), false, '鏡頭已停 → 重接');
    io.provider.enabled = false;
    x.__camVid = vidB; track.readyState = 'live';
    assert.strictEqual(skip(x, 'on'), false, '攝影機關著 → 照常開');
    assert.strictEqual(skip({}, 'on'), false, '出錯時照常（不擋）');
});

test('__camSkip：10 秒內一直沒接上就再試一次', () => {
    const skip = camSkip();
    const io = { mirror: true, provider: { enabled: true, video: null, _track: null } };
    const x = { runtime: { ioDevices: { video: io } } };
    camSkip.now = 500;
    assert.strictEqual(skip(x, 'on'), false);
    camSkip.now = 9000;
    assert.strictEqual(skip(x, 'on'), true);
    camSkip.now = 11000;
    assert.strictEqual(skip(x, 'on'), false);
});

test('ML2：分類完釋放特徵張量；ml5 KNN 自建的張量用完釋放', () => {
    assert.strictEqual(out.split('var _ft=t;this.knnClassifier.classify(t,(function(t,o){try{_ft&&"function"==typeof _ft.dispose&&!_ft.isDisposed&&_ft.dispose()}catch(_e){}').length - 1, 1);
    assert.strictEqual(out.split('y(function(_own,_p){_own&&_p.then((function(){a.dispose()}),(function(){a.dispose()}));return _p}(Array.isArray(t),this.classifyInternal(a,A)),i)').length - 1, 1);
});

test('ml5 KNN 包裝：陣列輸入用完釋放、張量輸入不動（呼叫端自己釋放）', async () => {
    const wrap = (t, a, inner) => (function (_own, _p) { _own && _p.then((function () { a.dispose(); }), (function () { a.dispose(); })); return _p; }(Array.isArray(t), inner));
    let disposed = 0; const a = { dispose() { disposed++; } };
    await wrap([1, 2], a, Promise.resolve('ok'));
    await new Promise(r => setImmediate(r));
    assert.strictEqual(disposed, 1);
    await wrap(a, a, Promise.resolve('ok')); await new Promise(r => setImmediate(r));
    assert.strictEqual(disposed, 1, '傳進來的是張量時不由這裡釋放');
    await wrap([1], a, Promise.reject(new Error('x'))).catch(() => {}); await new Promise(r => setImmediate(r));
    assert.strictEqual(disposed, 2, '分類失敗也要釋放');
});

test('facemesh：找臉換算包進 tidy 並釋放 scaleFactor', () => {
    assert.strictEqual(out.split('const i=Object(Q.tidy)((()=>n.map((e=>Ll(').length - 1, 1);
    assert.strictEqual(out.split('n.forEach(vl),A.dispose(),this.updateRegionsOfInterest(i)').length - 1, 1);
    assert.ok(!out.includes('const i=n.map((e=>Ll(function(e,t){'), '舊寫法不該還在');
});

test('handpose：下一次至少等這次辨識花的時間，原本的間隔設定仍是下限', () => {
    assert.ok(out.includes('var _d=0;if(_v.videoWidth>0&&_v.readyState>=2){var _t0=performance.now();'));
    assert.ok(out.includes('setTimeout(_step,Math.max(null!=o.handpose.predictInterval?o.handpose.predictInterval:null!=window.__mlPredictInterval?window.__mlPredictInterval:33,_d))'));
    const at = out.indexOf('var _step=function(){');
    const src = out.slice(at, out.indexOf('};_step()', at) + 2);
    assert.doesNotThrow(() => new Function(src), '迴圈函式語法正確');
});

test('1.6.5 的修補都還在', () => {
    assert.ok(out.includes('window.__askConfirm=function(o)'));
    assert.ok(out.includes('_X=window.__ml2FeatureDim||256'));
    assert.ok(out.includes('HandLandmarker.createFromOptions'));
});
