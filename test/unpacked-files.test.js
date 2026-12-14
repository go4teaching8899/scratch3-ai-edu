'use strict';

// 免安裝版解壓在暫存資料夾的檔案：啟動時把日期改成現在，依日期清理暫存檔的軟體才不會把它們當舊檔。
// Run: node --test test/unpacked-files.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { refreshFileDates } = require('../unpacked-files.js');

const OLD = new Date('2026-11-18T01:35:10Z');
const NOW = new Date('2026-12-13T10:00:00Z');
const makeTree = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unpacked-files-test-'));
    fs.mkdirSync(path.join(dir, 'locales'));
    fs.mkdirSync(path.join(dir, 'resources'));
    const files = ['resources.pak', 'icudtl.dat', path.join('locales', 'zh-TW.pak'), path.join('resources', 'app.asar')].map((f) => path.join(dir, f));
    files.forEach((f) => { fs.writeFileSync(f, 'x'); fs.utimesSync(f, OLD, OLD); });
    return { dir, files };
};

test('資料夾裡每一個檔（含子資料夾）的修改與存取日期都改成指定時間', () => {
    const { dir, files } = makeTree();
    const result = refreshFileDates(dir, NOW);
    assert.deepStrictEqual(result, { refreshed: 4, failed: 0 });
    files.forEach((f) => {
        assert.strictEqual(fs.statSync(f).mtime.getTime(), NOW.getTime(), f);
        assert.strictEqual(fs.statSync(f).atime.getTime(), NOW.getTime(), f);
    });
    fs.rmSync(dir, { recursive: true });
});

test('檔案內容不變', () => {
    const { dir, files } = makeTree();
    refreshFileDates(dir, NOW);
    files.forEach((f) => assert.strictEqual(fs.readFileSync(f, 'utf8'), 'x'));
    fs.rmSync(dir, { recursive: true });
});

test('資料夾不存在時不丟例外', () => {
    assert.deepStrictEqual(refreshFileDates(path.join(os.tmpdir(), 'unpacked-files-no-such-dir'), NOW), { refreshed: 0, failed: 0 });
});

test('個別檔案改不動時算進 failed，其他檔照常處理', () => {
    const { dir, files } = makeTree();
    const real = fs.utimesSync;
    fs.utimesSync = (f, a, m) => { if (path.basename(f) === 'icudtl.dat') throw new Error('EPERM'); return real(f, a, m); };
    let result;
    try { result = refreshFileDates(dir, NOW); } finally { fs.utimesSync = real; }
    assert.deepStrictEqual(result, { refreshed: 3, failed: 1 });
    assert.strictEqual(fs.statSync(files[0]).mtime.getTime(), NOW.getTime());
    fs.rmSync(dir, { recursive: true });
});
