/*
 * patch-174.js — patch-173（1.7.3 的 bundle）+ 1.7.4 的修正（D-2026-0034，取代 D-2026-0024 的「先不改」）。
 *
 *   A. ML2Scratch 取標籤：最接近的 3 筆裡取得票最多的標籤。
 *      1.7.3 以前是「有得票的標籤裡列舉順序最後面的那一個」（上游原有行為），兩票對一票也會輸給編號大的。
 *      平手（三個標籤各一票，或只有兩筆時一比一）：再問一次「最接近的 1 筆」，取它得票的標籤
 *      （那次回來的 label 是內部編號，不是標籤名稱，所以從 confidencesByLabel 取）。
 *      特徵張量要等這一次問完才釋放。
 *   B.「標籤」還沒有辨識結果時回報空字串（作品與監看框都一樣；1.7.3 只改了監看框）。
 *
 * 離線計分（tools/ml2-quality.js）用同一條規則，e2e/ml2-offline-agree.js 逐筆比對。
 *
 * 用法：node patch-174.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-174.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-173-for-174-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-173.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const count = (needle) => out.split(needle).length - 1;
const replaceOnce = function (needle, repl, label) {
    if (count(needle) !== 1) throw new Error(label + '：錨點應恰好一處，實際 ' + count(needle));
    out = out.replace(needle, () => repl);
};

const DISPOSE = 'try{_ft&&"function"==typeof _ft.dispose&&!_ft.isDisposed&&_ft.dispose()}catch(_e){}';
const REPORT = 'e.when_received=!0,e.when_received_arr[e.label]=!0,e.runtime.startHats("ml2scratch_whenReceived"),e.runtime.startHats("ml2scratch_whenReceivedAny")';
const OLD_TOP = '{key:"getTopConfidenceLabel",value:function(e){var t;for(var o in e)e[o]>0&&(t=o);return t}}';

// ---- A. 取標籤 ----
replaceOnce(
    '(function(t,o){' + DISPOSE + 't?console.error(t):(e.label=e.getTopConfidenceLabel(o.confidencesByLabel),' + REPORT + ')}))',
    '(function(t,o){var d=function(){' + DISPOSE + '},f=function(l){e.label=l,' + REPORT + '};' +
    'if(t)return d(),void console.error(t);' +
    'var c=o.confidencesByLabel,l=e.getTopConfidenceLabel(c),m=0,n=0;' +
    'for(var k in c)c[k]>m?(m=c[k],n=1):c[k]===m&&m>0&&n++;' +            // n＝得票並列最多的標籤有幾個
    'if(n<2)return d(),void f(l);' +
    'e.knnClassifier.classify(_ft,1,(function(t2,o2){var l2=t2||!o2?void 0:e.getTopConfidenceLabel(o2.confidencesByLabel);d(),f(null==l2?l:l2)}))}))',
    '辨識回呼');
replaceOnce(OLD_TOP, '{key:"getTopConfidenceLabel",value:function(e){var t,m=0;for(var o in e)e[o]>m&&(t=o,m=e[o]);return t}}', '取標籤');
console.log('  ML2 取標籤：得票最多；平手取最接近那一筆');

// ---- B. 標籤：沒有結果回報空字串 ----
replaceOnce('{key:"getLabel",value:function(e,u){return null==this.label&&u&&u.thread&&u.thread.updateMonitor?"":this.label}}',
    '{key:"getLabel",value:function(e,u){return null==this.label?"":this.label}}', '標籤');
console.log('  ML2「標籤」沒有辨識結果時回報空字串');

// ---- 守門 ----
{
    if (count(OLD_TOP) !== 0) throw new Error('還有 1.7.3 以前的取標籤寫法');
    if (count('e.knnClassifier.classify(_ft,1,') !== 1) throw new Error('缺平手時問最接近一筆');
    if (count('"gui.sharedMessages.loadFromComputerTitle":"載入專案"') !== 1) throw new Error('缺 1.7.3 選單文字');
    if (!out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('缺 1.6.9 自動儲存 helper');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
