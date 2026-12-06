'use strict';

// patch-171.js（1.7.1）：ML2Scratch 的標籤一律當文字處理；「標籤數量1～10」沒有資料時回報 0。
// Run: node --test test/patch-171.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-171-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-171.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});
const count = (needle) => out.split(needle).length - 1;

test('訓練與重置單一標籤都先把標籤轉成文字', () => {
    assert.strictEqual(count('o.knnClassifier.addExample(f,String(e.LABEL)),o.updateCounts()'), 1);
    assert.strictEqual(count('o.knnClassifier.addExample(f,e.LABEL)'), 0);
    assert.strictEqual(count('t.knnClassifier.clearLabel(String(e.LABEL)),t.counts[e.LABEL]=0'), 1);
    assert.strictEqual(count('t.knnClassifier.clearLabel(e.LABEL)'), 0);
});

test('「標籤數量1～10」沒有資料時回報 0，有資料時回報張數', () => {
    for (let n = 1; n <= 10; n++) {
        const head = `{key:"getCountByLabel${n}",value:`;
        const a = out.indexOf(head);
        assert.ok(a > 0, head);
        const b = out.indexOf('}', a + head.length) + 1;
        const fn = new Function('return ' + out.slice(a + head.length, b))();
        assert.strictEqual(fn.call({ counts: {} }), 0, `標籤 ${n} 沒有資料`);
        assert.strictEqual(fn.call({}), 0, `標籤 ${n} counts 還沒建立`);
        assert.strictEqual(fn.call({ counts: { [n]: 7 } }), 7, `標籤 ${n} 有 7 張`);
        assert.strictEqual(fn.call({ counts: { [n]: 0 } }), 0, `標籤 ${n} 重置後`);
    }
    assert.strictEqual((out.match(/return this\.counts\?this\.counts\[\d+\]:0\}/g) || []).length, 0);
});

test('1.6.9／1.7.0 的修正都還在，辨識取標籤的規則沒有動', () => {
    assert.strictEqual(count('/*__autosave169__*/'), 1);
    assert.ok(out.startsWith('/*__autosave169__*/(function pageHelper()'));
    assert.strictEqual(count('{key:"__dataJson",value:function(){'), 1);
    assert.strictEqual(count('e.knnClassifier.clearAllLabels()'), 2);
    assert.strictEqual(count('window.__camSkip(this,'), 3);
    assert.strictEqual(count('new Worker("hand-worker.js")'), 1);
    assert.strictEqual(count('{key:"getTopConfidenceLabel",value:function(e){var t;for(var o in e)e[o]>0&&(t=o);return t}}'), 1);
    assert.strictEqual(count('e.knnClassifier.addExample(f,"1"),e.updateCounts()'), 1);
});

test('與 patch-169 的產物相比只多 3 類改動', () => {
    const f = path.join(os.tmpdir(), `lib-169-for-171-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-169.js'), f], { stdio: 'pipe' });
    let prev = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
    prev = prev.split('o.knnClassifier.addExample(f,e.LABEL),o.updateCounts()').join('o.knnClassifier.addExample(f,String(e.LABEL)),o.updateCounts()');
    prev = prev.split('t.knnClassifier.clearLabel(e.LABEL),t.counts[e.LABEL]=0').join('t.knnClassifier.clearLabel(String(e.LABEL)),t.counts[e.LABEL]=0');
    prev = prev.replace(/return this\.counts\?this\.counts\[(\d+)\]:0\}/g, 'return this.counts&&this.counts[$1]||0}');
    assert.ok(prev === out, '除了這 3 類取代以外不應有其他差異');
});
