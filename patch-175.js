/*
 * patch-175.js — patch-174（1.7.4 的 bundle）+ 一處修正。
 *
 *   ML2Scratch「重置 [指定標籤]」：還沒有學習資料時 this.counts 是 null（剛開程式、或 1.7.3 起換作品之後），
 *   按下確認會丟「Cannot read properties of null」。改成先檢查 counts；沒有資料就什麼都不做。
 *   「重置全部」原本就不受影響（for...in null 不會進迴圈）。
 *
 * 用法：node patch-175.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-175.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-174-for-175-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-174.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const count = (needle) => out.split(needle).length - 1;
const replaceOnce = function (needle, repl, label) {
    if (count(needle) !== 1) throw new Error(label + '：錨點應恰好一處，實際 ' + count(needle));
    out = out.replace(needle, () => repl);
};

replaceOnce('else t.counts[e.LABEL]>0&&(t.knnClassifier.clearLabel(String(e.LABEL)),t.counts[e.LABEL]=0)',
    'else t.counts&&t.counts[e.LABEL]>0&&(t.knnClassifier.clearLabel(String(e.LABEL)),t.counts[e.LABEL]=0)', 'ML2 重置指定標籤');
console.log('  ML2「重置 [指定標籤]」：沒有學習資料時不出錯');

// ---- 守門 ----
{
    if (count('else t.counts[e.LABEL]>0&&') !== 0) throw new Error('還有沒檢查 counts 的重置');
    if (count('e.knnClassifier.classify(_ft,1,') !== 1) throw new Error('缺 1.7.4 平手時問最接近一筆');
    if (!out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('缺 1.6.9 自動儲存 helper');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
