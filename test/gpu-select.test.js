'use strict';

// Tests for the DirectX adapter-database parser used to pin Chromium onto the
// integrated GPU (use-adapter-luid) on dual-GPU machines.
// Run: node --test stretch3-electron/test/gpu-select.test.js

const test = require('node:test');
const assert = require('node:assert');

const { parseDirectXDatabase, luidToSwitchValue, pickAdapter, findAdapterLuid } =
    require('../app/gpu-select.js');

const FIXTURE = [
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\DirectX',
    '    DxDbVersion    REG_SZ    1.8.8',
    '    LastSeen    REG_QWORD    0x1dd498934de3728',
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\DirectX\\{AF2AC5AA-EFED-11EF-96C9-806E6F6E6963}',
    '    Description    REG_SZ    Microsoft Basic Render Driver',
    '    AdapterLuid    REG_QWORD    0x1205c',
    '    VendorId    REG_DWORD    0x1414',
    '    LastSeen    REG_QWORD    0x1dd498934de3728',
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\DirectX\\{11111111-0000-0000-0000-000000000001}',
    '    Description    REG_SZ    Intel(R) UHD Graphics 770',
    '    AdapterLuid    REG_QWORD    0xfedc',
    '    VendorId    REG_DWORD    0x8086',
    '    LastSeen    REG_QWORD    0x1dd400000000000',
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\DirectX\\{11111111-0000-0000-0000-000000000002}',
    '    Description    REG_SZ    Intel(R) UHD Graphics 770',
    '    AdapterLuid    REG_QWORD    0x1abcd',
    '    VendorId    REG_DWORD    0x8086',
    '    LastSeen    REG_QWORD    0x1dd498934de3728',
    '',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\DirectX\\{22222222-0000-0000-0000-000000000001}',
    '    Description    REG_SZ    NVIDIA GeForce RTX 5060 Ti',
    '    AdapterLuid    REG_QWORD    0x123456789a',
    '    VendorId    REG_DWORD    0x10de',
    '    LastSeen    REG_QWORD    0x1dd498934de3728',
    '',
].join('\r\n');

test('parseDirectXDatabase extracts one entry per adapter subkey', () => {
    const adapters = parseDirectXDatabase(FIXTURE);
    assert.strictEqual(adapters.length, 4);
    assert.ok(adapters.every(a => a.description && typeof a.luid === 'bigint'));
});

test('pickAdapter matches by exact name and prefers the freshest LastSeen', () => {
    const picked = pickAdapter(parseDirectXDatabase(FIXTURE), ['Intel(R) UHD Graphics 770']);
    assert.strictEqual(picked.luid, 0x1abcdn, 'stale duplicate was chosen');
});

test('pickAdapter returns null when nothing matches', () => {
    assert.strictEqual(pickAdapter(parseDirectXDatabase(FIXTURE), ['Radeon 780M']), null);
});

test('luidToSwitchValue renders high,low with a signed high part', () => {
    assert.strictEqual(luidToSwitchValue(0x1abcdn), '0,109517');
    assert.strictEqual(luidToSwitchValue(0x123456789An), '18,878082202');
    assert.strictEqual(luidToSwitchValue(0xFFFFFFFF00000001n), '-1,1');
});

test('findAdapterLuid finds this machine\'s real GPUs in the live database', t => {
    if (process.platform !== 'win32') return t.skip('windows only');
    const cp = require('child_process');
    // 與 main.js 同一條指令取真實顯示卡名稱
    let names = [];
    try {
        names = cp.execSync(
            'powershell -NoProfile -Command "(Get-CimInstance Win32_VideoController | Where-Object { $_.ConfigManagerErrorCode -eq 0 }).Name"',
            { encoding: 'utf8', timeout: 20000 }).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    } catch (e) { return t.skip('Win32_VideoController query failed: ' + e.message); }
    let listing = '';
    try {
        // 注意 JS 字串裡的反斜線要跳脫，否則路徑變成 HKLMSOFTWARE…、查詢永遠失敗
        listing = cp.execSync('reg query "HKLM\\SOFTWARE\\Microsoft\\DirectX" /s', { encoding: 'utf8' });
    } catch (e) { /* 視為沒有資料庫 */ }
    if (parseDirectXDatabase(listing).length === 0) {
        return t.skip('DirectX adapter database not present on this host');
    }
    assert.ok(names.length > 0, 'no GPU names reported by Win32_VideoController');
    const matched = names.filter(n => /^-?\d+,\d+$/.test(String(findAdapterLuid([n]))));
    assert.ok(matched.length >= 1, 'no real GPU name resolved to a LUID: ' + names.join(' | '));
    console.log('matched GPU: ' + matched.join(' | '));
});
