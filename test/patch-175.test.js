'use strict';

// patch-175.js：還沒有學習資料時「重置 [指定標籤]」不該出錯（counts 是 null）。
// Run: node --test test/patch-175.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-175-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-175.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});
// 從 bundle 取出 ML2Scratch 的 reset；它用到外層的 h（訊息表）、confirm、setTimeout，這裡換成假的（計時器立刻執行）
const resetWith = (ext, label) => {
    const head = '{key:"reset",value:function(e)';
    const a = out.indexOf(head, out.indexOf('get:function(){return"ml2scratch"}'));
    assert.ok(a > 0, head);
    let depth = 0; let b = out.indexOf('{', a + head.length - 1);
    for (;; b++) { if (out[b] === '{') depth++; else if (out[b] === '}' && --depth === 0) break; }
    const reset = new Function('h', 'confirm', 'setTimeout', 'return ' + out.slice(a + '{key:"reset",value:'.length, b + 1))(
        { confirm_reset: {} }, () => true, (fn) => fn());
    reset.call(ext, { LABEL: label });
};
const extension = (counts) => {
    const cleared = [];
    return { cleared, counts, locale: 'zh-tw', actionRepeated: () => false,
        knnClassifier: { clearLabel: (l) => cleared.push(l), clearAllLabels: () => cleared.push('all') } };
};

test('還沒有學習資料（counts 是 null）：重置數字標籤不出錯、不清任何東西', () => {
    const ext = extension(null);
    assert.doesNotThrow(() => resetWith(ext, 1));
    assert.deepStrictEqual(ext.cleared, []);
    assert.strictEqual(ext.counts, null);
});

test('還沒有學習資料：重置文字標籤不出錯', () => {
    const ext = extension(null);
    assert.doesNotThrow(() => resetWith(ext, '石頭'));
    assert.deepStrictEqual(ext.cleared, []);
});

test('還沒有學習資料：重置全部照舊', () => {
    const ext = extension(null);
    assert.doesNotThrow(() => resetWith(ext, 'all'));
    assert.deepStrictEqual(ext.cleared, ['all']);
});

test('有學習資料：重置指定標籤照舊（轉成文字、張數歸零，其他標籤不動）', () => {
    const ext = extension({ 1: 3, 石頭: 2 });
    resetWith(ext, 1);
    assert.deepStrictEqual(ext.cleared, ['1']);
    assert.deepStrictEqual(ext.counts, { 1: 0, 石頭: 2 });
});

test('有學習資料但這個標籤沒有：不清、不新增張數', () => {
    const ext = extension({ 1: 3 });
    resetWith(ext, '布');
    assert.deepStrictEqual(ext.cleared, []);
    assert.deepStrictEqual(ext.counts, { 1: 3 });
});

test('bundle 裡不再有沒檢查 counts 的寫法；1.7.4 的規則還在', () => {
    assert.strictEqual(out.split('else t.counts[e.LABEL]>0&&').length - 1, 0);
    assert.strictEqual(out.split('e.knnClassifier.classify(_ft,1,').length - 1, 1);
});
