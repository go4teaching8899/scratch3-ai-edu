/*
 * competition-guard.js 的單元測試：系統資料夾從「本程序已載入的 ntdll.dll」取得，不看 PATH／SystemRoot 等環境變數。
 * 2026-11-19 新機驗收實測：PATH 最前面放假的 reg.cmd／powershell 可讓獨顯偵測與 16GB 上限失效
 * （_handoff/logs/accept-170n.md 第四節）。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Guard = require('../competition-guard.js');

test('systemDirFromSharedObjects：取 ntdll.dll 所在資料夾，大小寫不拘', () => {
    assert.strictEqual(Guard.systemDirFromSharedObjects(
        ['C:\\Temp\\ns1.tmp\\Scratch3-AI-Edu.exe', 'C:\\WINDOWS\\SYSTEM32\\ntdll.dll', 'C:\\WINDOWS\\System32\\KERNEL32.DLL']), 'C:\\WINDOWS\\SYSTEM32');
    assert.strictEqual(Guard.systemDirFromSharedObjects(['D:\\Windows\\System32\\NTDLL.DLL']), 'D:\\Windows\\System32');
});

test('systemDirFromSharedObjects：找不到、不是絕對路徑、輸入不是陣列都回 null', () => {
    assert.strictEqual(Guard.systemDirFromSharedObjects([]), null);
    assert.strictEqual(Guard.systemDirFromSharedObjects(['C:\\x\\fake-ntdll.dll', 'ntdll.dll', '.\\ntdll.dll']), null);
    assert.strictEqual(Guard.systemDirFromSharedObjects(undefined), null);
});

test('systemTools：reg.exe 與 powershell.exe 的絕對路徑', () => {
    assert.deepStrictEqual(Guard.systemTools('C:\\WINDOWS\\SYSTEM32'), {
        reg: 'C:\\WINDOWS\\SYSTEM32\\reg.exe',
        powershell: 'C:\\WINDOWS\\SYSTEM32\\WindowsPowerShell\\v1.0\\powershell.exe',
    });
});
