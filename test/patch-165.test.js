'use strict';

// patch-165.js 的產物檢查：patch-164 再加關閉提醒與刪除角色確認（頁面內對話框，不用 window.confirm）。
// Run: node --test test/patch-165.test.js（會真的跑一次 patch，約數秒）

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(os.tmpdir(), 'lib-165-under-test.js');

let out;
test.before(() => {
    execFileSync(process.execPath, [path.join(ROOT, 'patch-165.js'), OUT], { stdio: 'pipe' });
    out = fs.readFileSync(OUT, 'utf8');
});
test.after(() => { try { fs.unlinkSync(OUT); } catch (e) { /* ignore */ } });

const count = needle => out.split(needle).length - 1;

test('helper 放在 bundle 最前面，定義 __askConfirm 與 __askClose', () => {
    assert.ok(out.startsWith('(function(){if(typeof window==="undefined"||window.__askConfirm)return;'));
    const helper = out.slice(0, out.indexOf('})();\n') + 5);
    assert.ok(helper.includes('window.__askConfirm=function(o)'));
    assert.ok(helper.includes('window.__askClose=function()'));
    assert.ok(!helper.includes('window.confirm('), '不可用原生 confirm（Electron 會吃掉鍵盤焦點）');
    assert.ok(helper.includes('no.focus()'), '預設焦點要在取消鈕');
});

test('關閉提醒文字提到兩種要存的東西', () => {
    assert.ok(out.includes('檔案 → 下載到你的電腦'));
    assert.ok(out.includes('下載學習資料'));
});

test('刪除角色先確認：deleteSprite 只在確認後的 _do 裡呼叫', () => {
    assert.strictEqual(count('this.props.vm.deleteSprite('), 0);
    assert.strictEqual(count('var _do=function(){var o=t.props.vm.deleteSprite(e)'), 1);
    assert.ok(out.includes('then(function(ok){if(ok)_do()})'));
    assert.ok(out.includes('deletedItem:"Sprite"'), '復原角色功能要保留');
});

test('helper 在沒有 window 的環境不會出錯，且只定義一次', () => {
    const helper = out.slice(0, out.indexOf('})();\n') + 5);
    assert.doesNotThrow(() => new Function(helper)());
    const win = { __askConfirm: function () {} };
    const keep = win.__askConfirm;
    new Function('window', helper)(win);
    assert.strictEqual(win.__askConfirm, keep, '已定義就不覆蓋');
});

test('patch-164 的修補都還在', () => {
    assert.ok(out.includes('HandLandmarker.createFromOptions'));
    assert.ok(out.includes('null!=window.__mlPredictInterval?window.__mlPredictInterval:33'));
    assert.ok(out.includes('這份學習資料是舊實驗版（1.5.x）儲存的'));
    assert.ok(out.includes('data-ml-toast'));
});
