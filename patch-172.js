/*
 * patch-172.js — patch-171（1.7.1 的 bundle）+ ML2Scratch「標籤數量」與判斷計時器修正（D-2026-0026）。
 * 版號未定（2026-12-09 使用者裁定先不定），檔名的 172 只是接在 171 後面的序號。
 *
 * 現場回報（1.7.0 與 1.7.1 教學版都重現，e2e/ml2-count-timer.js）：
 *   1. 還沒有任何範例時執行「標籤數量[ ]」會丟例外（this.counts 是 null），作品停住。
 *   2. 1.7.1 把「標籤數量1～10」沒有資料時改成回報 0；有隊伍用「標籤數量1」的回傳值判斷
 *      是否已有範例來避開第 1 點，只教文字標籤時就一直被判成沒有範例。
 *   3. 模型載完前執行過「每隔[ ]秒標記一次」或「[開啟]分類」時，模型載完的 callback 直接
 *      開新的計時器、蓋掉 this.timer，舊的計時器再也清不掉：關閉分類、停止都停不了判斷。
 *
 * 修法：
 *   A.「標籤數量1～10」：作品讀到的值改回與 1.7.0 相同（已有其他標籤的範例、但這個標籤
 *      沒有資料時是 undefined）。只有舞台監看框來讀時回報 0，監看框才不會停在舊數字
 *      （例如上傳一份不含該標籤的學習資料之後）。
 *   B.「標籤數量[ ]」：this.counts 還沒建立時回報 0。
 *   C. 模型載完的 callback 先清掉已經存在的計時器再開新的。
 * 1.7.1 的標籤轉文字（訓練、重置單一標籤）保留；辨識取標籤的規則不動（D-2026-0024）。
 * 沒有新增給使用者看的文字。
 *
 * 用法：node patch-172.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-172.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-171-for-172-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-171.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const count = (needle) => out.split(needle).length - 1;
const replaceOnce = function (needle, repl, label) {
    if (count(needle) !== 1) throw new Error(label + '：錨點應恰好一處，實際 ' + count(needle));
    out = out.split(needle).join(repl);
};
const countReporter = (n) => '{key:"getCountByLabel' + n + '",value:function(e,u){return this.counts?void 0===this.counts[' + n +
    ']&&u&&u.thread&&u.thread.updateMonitor?0:this.counts[' + n + ']:0}}';

// ---- A. 標籤數量1～10：作品讀到的值同 1.7.0；監看框沒有資料時顯示 0 ----
for (let n = 1; n <= 10; n++) {
    replaceOnce('{key:"getCountByLabel' + n + '",value:function(){return this.counts&&this.counts[' + n + ']||0}}', countReporter(n), '標籤數量' + n);
}
console.log('  ML2 標籤數量1～10：作品讀到的值同 1.7.0，監看框沒有資料時顯示 0');

// ---- B. 標籤數量[ ]：還沒有任何範例時回報 0 ----
replaceOnce('{key:"getCountByLabel",value:function(e){return this.counts[e.LABEL]?this.counts[e.LABEL]:0}}',
    '{key:"getCountByLabel",value:function(e){return this.counts&&this.counts[e.LABEL]||0}}', '標籤數量[ ]');
console.log('  ML2 標籤數量[ ]：還沒有範例時回報 0');

// ---- C. 模型載完：先清掉已經存在的判斷計時器 ----
replaceOnce('console.log("[featureExtractor] Model Loaded!"),o.timer=setInterval(',
    'console.log("[featureExtractor] Model Loaded!"),o.timer&&clearInterval(o.timer),o.timer=setInterval(', 'ML2 模型載完的計時器');
console.log('  ML2 模型載完：先清掉舊的判斷計時器');

// ---- 守門 ----
{
    for (let n = 1; n <= 10; n++) if (count(countReporter(n)) !== 1) throw new Error('標籤數量' + n + ' 應恰好一處');
    if (count('this.counts[e.LABEL]?this.counts[e.LABEL]:0') !== 0) throw new Error('「標籤數量[ ]」還有沒檢查 counts 的寫法');
    if (count('o.knnClassifier.addExample(f,String(e.LABEL)),o.updateCounts()') !== 1) throw new Error('缺 1.7.1 訓練標籤轉文字');
    if (count('t.knnClassifier.clearLabel(String(e.LABEL)),t.counts[e.LABEL]=0') !== 1) throw new Error('缺 1.7.1 重置標籤轉文字');
    if (count('{key:"getTopConfidenceLabel",value:function(e){var t;for(var o in e)e[o]>0&&(t=o);return t}}') !== 1) throw new Error('辨識取標籤的規則不該被動到');
    if (!out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('缺 1.6.9 自動儲存 helper');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
