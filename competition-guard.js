/*
 * competition-guard.js — 比賽版公平性補強用的純函式（主程序用；不依賴 electron，可單元測試）。
 *
 * 2026-11-19 實測：獨顯偵測與 16GB 上限靠 `reg`／`powershell` 兩個外部指令，原本用檔名呼叫，
 * PATH 最前面放一個假的就失效。改成用絕對路徑；系統資料夾不讀環境變數（SystemRoot 一樣改得掉），
 * 而是看本程序已經載入的 ntdll.dll 在哪裡（由主程序把 process.report 的 sharedObjects 傳進來）。
 */
'use strict';

// Windows 路徑一律用反斜線組，不用 path（單元測試在任何平台結果都一樣）
function systemDirFromSharedObjects(sharedObjects) {
    if (!Array.isArray(sharedObjects)) return null;
    for (const file of sharedObjects) {
        const m = /^([A-Za-z]:\\.+)\\ntdll\.dll$/i.exec(String(file));
        if (m) return m[1];
    }
    return null;
}

function systemTools(systemDir) {
    return {
        reg: systemDir + '\\reg.exe',
        powershell: systemDir + '\\WindowsPowerShell\\v1.0\\powershell.exe',
    };
}

// 會讓「封鎖獨顯」失效的 Chromium 參數：顯示卡程序併進主程序後，停用硬體加速就管不到它
const FORBIDDEN_SWITCHES = ['in-process-gpu', 'single-process'];

module.exports = { systemDirFromSharedObjects, systemTools, FORBIDDEN_SWITCHES };
