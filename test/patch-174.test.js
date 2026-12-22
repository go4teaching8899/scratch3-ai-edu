'use strict';

// patch-174.js：1.7.4 的 ML2Scratch 取標籤規則與「標籤」積木空值（D-2026-0034）。
// Run: node --test test/patch-174.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-174-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-174.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});
// 從 bundle 取出 ML2Scratch 類別裡的一個方法（大括號配對），變成可以直接呼叫的函式
const method = (key, params) => {
    const head = `{key:"${key}",value:function(${params})`;
    const a = out.indexOf(head, out.indexOf('get:function(){return"ml2scratch"}'));
    assert.ok(a > 0, head);
    let depth = 0; let b = out.indexOf('{', a + head.length - 1);
    for (;; b++) { if (out[b] === '{') depth++; else if (out[b] === '}' && --depth === 0) break; }
    return new Function('return ' + out.slice(a + '{key:"'.length + key.length + '",value:'.length, b + 1))();
};

// 假的擴充：knnClassifier.classify(特徵, [k], 回呼) 依 k 回不同結果
const fakeExtension = (byThree, nearest) => {
    const hats = []; const calls = []; let disposed = 0;
    const feature = { isDisposed: false, dispose() { disposed += 1; this.isDisposed = true; } };
    const ext = {
        label: null, when_received: false, when_received_arr: {},
        input: { tagName: 'CANVAS' }, canvas: {},
        runtime: { ioDevices: { video: { provider: null } }, startHats: (h) => hats.push(h) },
        featureExtractor: { infer: () => feature },
        knnClassifier: {
            getNumLabels: () => 3,
            classify(t, k, cb) {
                if (typeof k === 'function') { cb = k; k = 3; }
                calls.push({ k, disposedBefore: t.isDisposed });
                // 問最接近的 1 筆時，回來的 label 是內部編號（不是標籤名稱），名稱要從得票看
                const one = {}; Object.keys(byThree).forEach((name) => { one[name] = name === nearest ? 1 : 0; });
                cb(null, k === 1 ? { label: '0', confidencesByLabel: one } : { confidencesByLabel: byThree });
            },
        },
    };
    ext.getTopConfidenceLabel = method('getTopConfidenceLabel', 'e');
    ext.classify = method('classify', '');
    return { ext, hats, calls, disposedCount: () => disposed };
};

test('得票最多的標籤勝出，不看編號大小', () => {
    const top = method('getTopConfidenceLabel', 'e');
    assert.strictEqual(top({ 1: 2 / 3, 2: 1 / 3 }), '1');
    assert.strictEqual(top({ 1: 1 / 3, 2: 2 / 3 }), '2');
    assert.strictEqual(top({ 石頭: 1, 布: 0 }), '石頭');
    assert.strictEqual(top({ 1: 0, 2: 0 }), undefined);
    assert.strictEqual(top(undefined), undefined);
});

test('辨識：二比一時直接取多數，不多問一次，特徵有釋放', () => {
    const f = fakeExtension({ 1: 2 / 3, 2: 1 / 3 }, '2');
    f.ext.classify();
    assert.strictEqual(f.ext.label, '1');
    assert.deepStrictEqual(f.calls.map((c) => c.k), [3]);
    assert.strictEqual(f.disposedCount(), 1);
    assert.strictEqual(f.ext.when_received_arr['1'], true);
    assert.deepStrictEqual(f.hats, ['ml2scratch_whenReceived', 'ml2scratch_whenReceivedAny']);
});

test('辨識：三個標籤各一票時取最接近那一筆的標籤；問最近那一筆時特徵還沒釋放', () => {
    const f = fakeExtension({ 1: 1 / 3, 2: 1 / 3, 3: 1 / 3 }, '2');
    f.ext.classify();
    assert.strictEqual(f.ext.label, '2');
    assert.deepStrictEqual(f.calls, [{ k: 3, disposedBefore: false }, { k: 1, disposedBefore: false }]);
    assert.strictEqual(f.disposedCount(), 1);
    assert.strictEqual(f.ext.when_received_arr['2'], true);
});

test('辨識：只有兩筆、一比一時也取最接近那一筆', () => {
    const f = fakeExtension({ 1: 0.5, 2: 0.5 }, '1');
    f.ext.classify();
    assert.strictEqual(f.ext.label, '1');
});

test('「標籤」還沒有辨識結果時回報空字串（作品與監看框都一樣）；有結果照回', () => {
    const getLabel = method('getLabel', 'e,u');
    for (const caller of [{}, { thread: { updateMonitor: true } }]) {
        assert.strictEqual(getLabel.call({ label: null }, {}, caller), '');
        assert.strictEqual(getLabel.call({ label: undefined }, {}, caller), '');
        assert.strictEqual(getLabel.call({ label: '3' }, {}, caller), '3');
    }
});

test('1.7.3 以前的取標籤寫法不在了', () => {
    assert.strictEqual(out.split('for(var o in e)e[o]>0&&(t=o);return t').length - 1, 0);
});
