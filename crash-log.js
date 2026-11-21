/*
 * crash-log.js — 1.6.9 當掉紀錄 crash-log.txt（放在自動儲存資料夾；主程序用，不依賴 electron）。
 * 一行一筆、只附加；超過 1MB 就把舊的改名成 .old 重新開始。寫不了回傳 false，不丟例外。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const CRASH_LOG = 'crash-log.txt';
const CRASH_LOG_MAX_BYTES = 1024 * 1024;

function appendCrashLog(dir, fields) {
    try {
        const file = path.join(dir, CRASH_LOG);
        try {
            if (fs.statSync(file).size > CRASH_LOG_MAX_BYTES) {
                try { fs.unlinkSync(file + '.old'); } catch (e) { /* 沒有就算了 */ }
                fs.renameSync(file, file + '.old');
            }
        } catch (e) { /* 還沒有檔 */ }
        const clean = (v) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').slice(0, 600);
        const line = Object.keys(fields).map(k => (k === 'time' || k === 'kind') ? clean(fields[k]) : k + '=' + clean(fields[k])).join('\t');
        fs.appendFileSync(file, line + '\r\n');
        return true;
    } catch (e) { return false; }
}

module.exports = { CRASH_LOG, appendCrashLog };
