/*
 * gpu-select.js — 從 Windows 的 DirectX 轉接器資料庫（HKLM\SOFTWARE\Microsoft\
 * DirectX 的每卡 GUID 子鍵）查出指定顯示卡的 LUID，給 Chromium 的
 * use-adapter-luid 參數做「確定性選卡」——雙顯卡機除了 GpuPreference 偏好
 * 之外，再直接指名內顯，雙保險（2026-09 競賽公平性需求）。
 *
 * 只在主程序使用（execSync reg query）；解析邏輯是純函式，測試直接餵文字。
 * 注意：LUID 每次開機都會變，但這個資料庫由系統在開機/裝置列舉時刷新
 * （LastSeen 可辨新舊）；同名多筆時取 LastSeen 最新的一筆。
 */
'use strict';

// 把 `reg query HKLM\SOFTWARE\Microsoft\DirectX /s` 的輸出拆成每卡一筆。
const parseDirectXDatabase = function (regText) {
    const adapters = [];
    let current = null;
    for (const line of String(regText).split(/\r?\n/)) {
        const keyMatch = line.match(/^HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\DirectX\\\{/i);
        if (keyMatch) {
            current = { description: null, luid: null, lastSeen: 0n };
            adapters.push(current);
            continue;
        }
        if (!current) continue;
        let m = line.match(/^\s+Description\s+REG_SZ\s+(.+)$/);
        if (m) { current.description = m[1].trim(); continue; }
        m = line.match(/^\s+AdapterLuid\s+REG_QWORD\s+0x([0-9a-f]+)$/i);
        if (m) { current.luid = BigInt('0x' + m[1]); continue; }
        m = line.match(/^\s+LastSeen\s+REG_QWORD\s+0x([0-9a-f]+)$/i);
        if (m) { current.lastSeen = BigInt('0x' + m[1]); continue; }
    }
    return adapters.filter(a => a.description && a.luid !== null);
};

// LUID（64 位元）→ Chromium use-adapter-luid 的 "high,low" 格式
// （high 是有號 32 位元、low 無號）。
const luidToSwitchValue = function (luid) {
    const low = luid & 0xFFFFFFFFn;
    let high = luid >> 32n;
    if (high >= 0x80000000n) high -= 0x100000000n;
    return `${high},${low}`;
};

// 在資料庫裡找「名稱完全等於 names 之一」的卡；同名多筆取 LastSeen 最新。
const pickAdapter = function (adapters, names) {
    const wanted = new Set(names.map(n => n.trim().toLowerCase()));
    let best = null;
    for (const adapter of adapters) {
        if (!wanted.has(adapter.description.trim().toLowerCase())) continue;
        if (!best || adapter.lastSeen > best.lastSeen) best = adapter;
    }
    return best;
};

// 主程序用的一站式查詢：回傳 use-adapter-luid 參數值，查不到回 null。
// regExe：主程序傳入 reg.exe 的絕對路徑（不經 cmd、不查 PATH）；測試不傳時用檔名。
const findAdapterLuid = function (names, regExe) {
    if (process.platform !== 'win32' || !names || !names.length) return null;
    let listing;
    try {
        listing = require('child_process').execFileSync(regExe || 'reg',
            ['query', 'HKLM\\SOFTWARE\\Microsoft\\DirectX', '/s'], { encoding: 'utf8' });
    } catch (e) {
        return null;
    }
    const picked = pickAdapter(parseDirectXDatabase(listing), names);
    return picked ? luidToSwitchValue(picked.luid) : null;
};

module.exports = {
    parseDirectXDatabase: parseDirectXDatabase,
    luidToSwitchValue: luidToSwitchValue,
    pickAdapter: pickAdapter,
    findAdapterLuid: findAdapterLuid,
};
