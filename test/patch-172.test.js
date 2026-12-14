'use strict';

// patch-172.js：ML2Scratch「標籤數量」與判斷計時器的修正（D-2026-0026）。
// Run: node --test test/patch-172.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const generate = (script) => {
    const f = path.join(os.tmpdir(), `lib-${script}-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, script), f], { stdio: 'pipe' });
    const text = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
    return text;
};
let out;
test.before(() => { out = generate('patch-172.js'); });
const count = (needle) => out.split(needle).length - 1;
// 從 bundle 取出一個方法，變成可以直接呼叫的函式
// （ml5 的 KNN 包裝裡也有一個沒有參數的 getCountByLabel，所以連參數一起比對）
const method = (key, params) => {
    const head = `{key:"${key}",value:`;
    const a = out.indexOf(head + 'function(' + params + ')');
    assert.ok(a > 0, head);
    assert.strictEqual(out.indexOf(head + 'function(' + params + ')', a + 1), -1, head + ' 應只有一處');
    const b = out.indexOf('}', a + head.length) + 1;
    return new Function('return ' + out.slice(a + head.length, b))();
};
const script = {};                                   // 積木由作品的程式執行
const monitor = { thread: { updateMonitor: true } }; // 積木由舞台上的監看框執行

test('「標籤數量1～10」：作品讀到的值與 1.7.0 相同', () => {
    for (let n = 1; n <= 10; n++) {
        const fn = method('getCountByLabel' + n, 'e,u');
        assert.strictEqual(fn.call({ counts: null }, {}, script), 0, `標籤 ${n}：還沒有任何範例`);
        assert.strictEqual(fn.call({ counts: { 石頭: 3 } }, {}, script), undefined, `標籤 ${n}：只有別的標籤有範例`);
        assert.strictEqual(fn.call({ counts: { [n]: 7 } }, {}, script), 7, `標籤 ${n}：有 7 張`);
        assert.strictEqual(fn.call({ counts: { [n]: 0 } }, {}, script), 0, `標籤 ${n}：重置後`);
        assert.strictEqual(fn.call({ counts: { 石頭: 3 } }, {}), undefined, `標籤 ${n}：沒有傳 util`);
    }
});

test('「標籤數量1～10」：舞台監看框在該標籤沒有資料時顯示 0，不停在舊數字', () => {
    for (let n = 1; n <= 10; n++) {
        const fn = method('getCountByLabel' + n, 'e,u');
        assert.strictEqual(fn.call({ counts: null }, {}, monitor), 0);
        assert.strictEqual(fn.call({ counts: { 石頭: 3 } }, {}, monitor), 0);
        assert.strictEqual(fn.call({ counts: { [n]: 7 } }, {}, monitor), 7);
        assert.strictEqual(fn.call({ counts: { [n]: 0 } }, {}, monitor), 0);
    }
});

test('「標籤數量[ ]」：還沒有任何範例時回報 0，不丟例外', () => {
    const fn = method('getCountByLabel', 'e');
    assert.strictEqual(fn.call({ counts: null }, { LABEL: '11' }), 0);
    assert.strictEqual(fn.call({ counts: null }, { LABEL: '前進' }), 0);
    assert.strictEqual(fn.call({ counts: { 前進: 4 } }, { LABEL: '前進' }), 4);
    assert.strictEqual(fn.call({ counts: { 前進: 4 } }, { LABEL: '11' }), 0);
    assert.strictEqual(fn.call({ counts: { 11: 2 } }, { LABEL: 11 }), 2);
    assert.strictEqual(fn.call({ counts: { 前進: 0 } }, { LABEL: '前進' }), 0);
});

test('模型載完時先清掉已經存在的判斷計時器', () => {
    assert.strictEqual(count('console.log("[featureExtractor] Model Loaded!"),o.timer&&clearInterval(o.timer),o.timer=setInterval((function(){o.classify()}),o.interval)'), 1);
    assert.strictEqual(count('console.log("[featureExtractor] Model Loaded!"),o.timer=setInterval('), 0);
});

test('1.7.1 的標籤轉文字修正還在，辨識取標籤的規則與其他修正沒有動', () => {
    assert.strictEqual(count('o.knnClassifier.addExample(f,String(e.LABEL)),o.updateCounts()'), 1);
    assert.strictEqual(count('t.knnClassifier.clearLabel(String(e.LABEL)),t.counts[e.LABEL]=0'), 1);
    assert.strictEqual(count('{key:"getTopConfidenceLabel",value:function(e){var t;for(var o in e)e[o]>0&&(t=o);return t}}'), 1);
    assert.ok(out.startsWith('/*__autosave169__*/(function pageHelper()'));
    assert.strictEqual(count('e.knnClassifier.clearAllLabels()'), 2);
    assert.strictEqual(count('window.__camSkip(this,'), 3);
    assert.strictEqual(count('new Worker("hand-worker.js")'), 1);
});

test('與 patch-171 的產物相比只有這 3 類改動', () => {
    let prev = generate('patch-171.js');
    prev = prev.replace(/\{key:"getCountByLabel(\d+)",value:function\(\)\{return this\.counts&&this\.counts\[\1\]\|\|0\}\}/g,
        '{key:"getCountByLabel$1",value:function(e,u){return this.counts?void 0===this.counts[$1]&&u&&u.thread&&u.thread.updateMonitor?0:this.counts[$1]:0}}');
    prev = prev.split('{key:"getCountByLabel",value:function(e){return this.counts[e.LABEL]?this.counts[e.LABEL]:0}}')
        .join('{key:"getCountByLabel",value:function(e){return this.counts&&this.counts[e.LABEL]||0}}');
    prev = prev.split('console.log("[featureExtractor] Model Loaded!"),o.timer=setInterval(')
        .join('console.log("[featureExtractor] Model Loaded!"),o.timer&&clearInterval(o.timer),o.timer=setInterval(');
    assert.ok(prev === out, '除了這 3 類取代以外不應有其他差異');
});
