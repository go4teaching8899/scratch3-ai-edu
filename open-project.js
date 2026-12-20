/*
 * open-project.js — 用作品檔啟動、教學版多開的視窗編號（1.7.3，D-2026-0030；主程序用，不依賴 electron）。
 *
 *   projectFileFromArgs  從啟動參數找出作品檔（在檔案上按右鍵→開啟檔案→選這個程式時，Windows 會把路徑當參數傳進來）
 *   openInPage           等頁面準備好，把檔案內容交給頁面的 window.__openProjectFile（patch-173）
 *   claimWindowNumber    教學版同時開第二個以上時，領一個編號（自動儲存資料夾與視窗標題用）
 */
'use strict';
const fs = require('fs');
const path = require('path');

const PROJECT_FILE = /\.sb[23]?$/i;
const MAX_WINDOWS = 20;

// argv[0] 是程式本身；回傳絕對路徑，沒有就 null
function projectFileFromArgs(argv, cwd, isFile) {
    for (const arg of (argv || []).slice(1)) {
        if (typeof arg !== 'string' || arg.startsWith('-') || !PROJECT_FILE.test(arg)) continue;
        const full = path.resolve(cwd || '.', arg);
        if (isFile(full)) return full;
    }
    return null;
}

const READY = 'typeof window.__openProjectFile==="function"&&/^SHOWING_/.test(String(window.__projState))';

// runInPage(js) → Promise<值>。回傳 'ok'（頁面開始載入）／'declined'（使用者不取代現有作品）／'unreadable'／'timeout'
async function openInPage(runInPage, readFile, file, opts) {
    let content;
    try { content = readFile(file).toString('base64'); } catch (e) { return 'unreadable'; }
    const send = 'window.__openProjectFile(' + JSON.stringify(content) + ',' + JSON.stringify(path.basename(file)) + ')';
    for (let i = 0; i < opts.tries; i++) {
        try {
            if (await runInPage(READY)) {
                const answer = await runInPage(send);
                if (answer === 'ok' || answer === 'declined') return answer;
            }
        } catch (e) { /* 頁面還在載入或正在換頁：再等 */ }
        await opts.sleep();
    }
    return 'timeout';
}

// dir 裡每個編號一個 window-N.pid（內容是占用它的程序編號）；占用的程式已結束就可以再用
function claimWindowNumber(dir, pid, isAlive) {
    try {
        fs.mkdirSync(dir, { recursive: true });
        for (let n = 2; n <= MAX_WINDOWS; n++) {
            const file = path.join(dir, 'window-' + n + '.pid');
            let owner = NaN;
            try { owner = Number(fs.readFileSync(file, 'utf8')); } catch (e) { /* 沒有這個檔 */ }
            if (Number.isInteger(owner) && owner !== pid && isAlive(owner)) continue;
            fs.writeFileSync(file, String(pid));
            return n;
        }
    } catch (e) { /* 資料夾不能用 */ }
    return null;
}

module.exports = { projectFileFromArgs, openInPage, claimWindowNumber };
