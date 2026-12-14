'use strict';

// 免安裝版每次啟動會把程式解壓到 %TEMP% 底下，解壓出來的檔修改日期是建置當天（舊日期），
// 而且執行中可以被刪除。現場三台電腦（2026-12-09 台北、12-12 新竹）執行到一半讀不到這些檔，
// 新開的視窗（F12、F2）把樣式碼當成文字顯示。啟動時把日期改成現在，
// 讓「清掉幾天前暫存檔」的軟體不把它們當舊檔。原因未經現場證實，這是預防措施（D-2026-0027）。

const fs = require('fs');
const path = require('path');

// 把 dir 底下每一個檔（含子資料夾）的修改與存取日期改成 when。改不動的檔略過，不丟例外。
function refreshFileDates(dir, when) {
    const result = { refreshed: 0, failed: 0 };
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return result; }
    for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            const inner = refreshFileDates(full, when);
            result.refreshed += inner.refreshed;
            result.failed += inner.failed;
        } else {
            try { fs.utimesSync(full, when, when); result.refreshed += 1; } catch (e) { result.failed += 1; }
        }
    }
    return result;
}

module.exports = { refreshFileDates };
