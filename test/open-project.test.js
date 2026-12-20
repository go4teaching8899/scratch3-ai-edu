'use strict';

// open-project.js：用作品檔啟動（1.7.3，D-2026-0030）。
// Run: node --test test/open-project.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { projectFileFromArgs, openInPage, claimWindowNumber } = require('../open-project.js');

const exists = (...files) => (f) => files.includes(f);

test('啟動參數裡找作品檔：跳過程式本身與開關，只認存在的 .sb3／.sb2／.sb', () => {
    const file = path.resolve('C:/作品/我的 作品.sb3');
    assert.strictEqual(projectFileFromArgs(['app.exe', file], 'C:/x', exists(file)), file);
    assert.strictEqual(projectFileFromArgs(['app.exe', '--no-update', '--update-url', 'http://a/b.sb3x', file], 'C:/x', exists(file)), file);
    assert.strictEqual(projectFileFromArgs(['app.exe'], 'C:/x', exists(file)), null);
    assert.strictEqual(projectFileFromArgs(['app.exe', file], 'C:/x', exists()), null, '檔案不存在');
    assert.strictEqual(projectFileFromArgs(['app.exe', 'C:/a/說明.txt'], 'C:/x', () => true), null);
    assert.strictEqual(projectFileFromArgs(['app.exe', '--x=a.sb3'], 'C:/x', () => true), null, '開關的值不算');
    assert.strictEqual(projectFileFromArgs([file], 'C:/x', () => true), null, '第一個是程式本身');
    const upper = path.resolve('C:/a/OLD.SB2');
    assert.strictEqual(projectFileFromArgs(['app.exe', upper], 'C:/x', exists(upper)), upper);
});

test('相對路徑照第二次啟動時的工作資料夾解開', () => {
    const full = path.resolve('D:/課程/第3課', 'a.sb3');
    assert.strictEqual(projectFileFromArgs(['app.exe', 'a.sb3'], 'D:/課程/第3課', exists(full)), full);
});

const noSleep = () => Promise.resolve();
test('交給頁面：頁面還沒好就等，好了才把檔案內容送過去一次', async () => {
    const scripts = []; let probes = 0;
    const run = async (js) => { scripts.push(js); if (js.indexOf('__openProjectFile(') < 0) return ++probes >= 3; return 'ok'; };
    const result = await openInPage(run, () => Buffer.from('PK'), 'C:/作品/甲 "乙".sb3', { tries: 10, sleep: noSleep });
    assert.strictEqual(result, 'ok');
    const sends = scripts.filter((s) => s.indexOf('__openProjectFile(') >= 0);
    assert.strictEqual(sends.length, 1);
    assert.ok(sends[0].includes(JSON.stringify(Buffer.from('PK').toString('base64'))) && sends[0].includes(JSON.stringify('甲 "乙".sb3')));
    assert.strictEqual(probes, 3);
});

test('交給頁面：使用者不取代、檔案讀不到、一直沒準備好，各有各的結果', async () => {
    assert.strictEqual(await openInPage(async (js) => (js.indexOf('__openProjectFile(') < 0 ? true : 'declined'), () => Buffer.from('x'), 'a.sb3', { tries: 3, sleep: noSleep }), 'declined');
    assert.strictEqual(await openInPage(async () => true, () => { throw new Error('EACCES'); }, 'a.sb3', { tries: 3, sleep: noSleep }), 'unreadable');
    let calls = 0;
    assert.strictEqual(await openInPage(async () => { calls++; throw new Error('page gone'); }, () => Buffer.from('x'), 'a.sb3', { tries: 4, sleep: noSleep }), 'timeout');
    assert.strictEqual(calls, 4);
    // 頁面說還在忙（上一個作品載入中）就再等
    let n = 0;
    assert.strictEqual(await openInPage(async (js) => (js.indexOf('__openProjectFile(') < 0 ? true : (++n < 3 ? 'busy' : 'ok')), () => Buffer.from('x'), 'a.sb3', { tries: 9, sleep: noSleep }), 'ok');
});

test('多開時的視窗編號：從 2 起找沒人用的；程式已經結束的編號可以再用', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'winnum-'));
    try {
        const alive = new Set([111, 222]);
        const isAlive = (pid) => alive.has(pid);
        assert.strictEqual(claimWindowNumber(dir, 111, isAlive), 2);
        assert.strictEqual(claimWindowNumber(dir, 222, isAlive), 3);
        alive.delete(111); alive.add(333);
        assert.strictEqual(claimWindowNumber(dir, 333, isAlive), 2, '2 號的程式已結束');
        fs.writeFileSync(path.join(dir, 'window-4.pid'), '不是數字');
        alive.add(444);
        assert.strictEqual(claimWindowNumber(dir, 444, isAlive), 4, '內容壞掉的當成沒人用');
        assert.strictEqual(claimWindowNumber(path.join(dir, 'window-2.pid', 'x'), 555, isAlive), null, '資料夾不能用時回傳 null');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
