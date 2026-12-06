/*
 * patch-171.js — 1.7.1（2026-12-06）= patch-169（1.6.9／1.7.0 的 bundle）+ ML2Scratch 標籤型別修正。
 *
 * 問題（1.7.0 教學版實測，D-2026-0025）：「學習標籤[ ]」的格子放進數字型別的值
 * （「變數改變 1」或運算結果）時，ml5 的 KNN 包裝把數字直接當成類別流水號，不登記標籤名稱：
 *   - 與文字標籤混用時，樣本歸到別的標籤；
 *   - 只用數字標籤時，辨識結果是空的，下載的學習資料沒有標籤名稱；
 *   - 重置後「標籤數量1～10」回報空值，舞台上的監看框停在舊數字。
 *
 * 修法：
 *   A. 訓練（train／trainAny）一律 String(LABEL)，數字 1 與文字 "1" 是同一個標籤。
 *   B. 重置單一標籤（reset／resetAny）一律 String(LABEL)，不會把數字當流水號去清別的類別。
 *   C. 「標籤數量1～10」沒有資料時回報 0。
 * 辨識取標籤的規則（getTopConfidenceLabel）不動（D-2026-0024）。沒有新增給使用者看的文字。
 *
 * 用法：node patch-171.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-171.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-169-for-171-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-169.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const count = (needle) => out.split(needle).length - 1;
const replaceOnce = function (needle, repl, label) {
    if (count(needle) !== 1) throw new Error(label + '：錨點應恰好一處，實際 ' + count(needle));
    out = out.split(needle).join(repl);
};

// ---- A. 訓練：標籤轉成文字 ----
replaceOnce('o.knnClassifier.addExample(f,e.LABEL),o.updateCounts()',
    'o.knnClassifier.addExample(f,String(e.LABEL)),o.updateCounts()', 'ML2 train');
console.log('  ML2 訓練：標籤一律當文字');

// ---- B. 重置單一標籤：標籤轉成文字 ----
replaceOnce('t.knnClassifier.clearLabel(e.LABEL),t.counts[e.LABEL]=0',
    't.knnClassifier.clearLabel(String(e.LABEL)),t.counts[e.LABEL]=0', 'ML2 reset');
console.log('  ML2 重置單一標籤：標籤一律當文字');

// ---- C. 標籤數量1～10：沒有資料回報 0 ----
{
    const pattern = /return this\.counts\?this\.counts\[(\d+)\]:0\}/g;
    const found = (out.match(pattern) || []).length;
    if (found !== 10) throw new Error('標籤數量1～10：應有 10 處，實際 ' + found);
    out = out.replace(pattern, 'return this.counts&&this.counts[$1]||0}');
    console.log('  ML2 標籤數量1～10：沒有資料回報 0');
}

// ---- 守門 ----
{
    if (count('o.knnClassifier.addExample(f,e.LABEL)') !== 0 || count('t.knnClassifier.clearLabel(e.LABEL)') !== 0) throw new Error('還有沒轉成文字的標籤');
    for (let n = 1; n <= 10; n++) {
        if (count('return this.counts&&this.counts[' + n + ']||0}') !== 1) throw new Error('標籤數量' + n + ' 應恰好一處');
    }
    if (count('{key:"getTopConfidenceLabel",value:function(e){var t;for(var o in e)e[o]>0&&(t=o);return t}}') !== 1) throw new Error('辨識取標籤的規則不該被動到');
    if (count('/*__autosave169__*/') !== 1 || !out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('缺 1.6.9 自動儲存 helper');
    if (count('e.knnClassifier.clearAllLabels()') !== 2) throw new Error('缺 1.6.7 學習資料存讀修正');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
