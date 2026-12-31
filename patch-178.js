/*
 * patch-178.js — patch-177（1.7.7 的 bundle）+ ML2Scratch 連續學習不再吃光顯示卡記憶體（D-2026-0038）。
 *
 *   1. tfjs 1.7.4 的貼圖池只收不放。ML2Scratch 每學一筆就換一塊更大的貼圖，舊的全留在池裡，
 *      顯示卡用量隨筆數平方成長，幾千筆就把繪圖環境撐爆（畫面變灰、學習資料全變 0）。
 *      改成：閒置貼圖合計超過 1677 萬格（最多約 256 MB）就整池還給顯示卡。
 *      bundle 裡有兩份 tfjs，兩份都改。
 *   2. 繪圖環境遺失時提示一次；之後 ML2Scratch 不再學習（筆數不再增加）、不下載、不辨識。
 *
 * 文字在 patch-178-text.js。
 * 用法：node patch-178.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { TEXT } = require('./patch-178-text.js');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-178.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-177-for-178-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-177.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const count = (needle) => out.split(needle).length - 1;
const replaceEach = function (needle, repl, times, label) {
    if (count(needle) !== times) throw new Error(label + '：錨點應恰好 ' + times + ' 處，實際 ' + count(needle));
    out = out.split(needle).join(repl);
};
const S = JSON.stringify;

// helper（放在攝影機提示 helper 前面）
const HELPER = '/*__gpu178__*/(function(){var LIMIT=16777216,lost=!1,last=0;' +
    // sign：+1 還進池裡、-1 從池裡借走
    'window.__texPoolFree=function(m,s,sign){m.__freeTexels=Math.max(0,(m.__freeTexels||0)+sign*s[0]*s[1]);' +
    'if(sign>0&&m.__freeTexels>LIMIT){for(var k in m.freeTextures){m.freeTextures[k].forEach(function(x){' +
    'try{m.gpgpu.deleteMatrixTexture(x)}catch(_e){}});m.freeTextures[k]=[]}m.numFreeTextures=0;m.__freeTexels=0}};' +
    // quiet：定時辨識用，只擋不再提示
    'window.__gpuLostHint=function(quiet){if(!lost)return!1;var now=Date.now();' +
    'if(!quiet&&(!last||now-last>=3e4)){last=now;try{window.alert(' + S(TEXT.gpuLost) + ')}catch(_e){}}return!0};' +
    'window.__gpuLost=function(){if(lost)return;lost=!0;window.__gpuLostHint()}})();';
replaceEach('/*__camhint177__*/', HELPER + '/*__camhint177__*/', 1, 'helper');

// 1. 貼圖池
replaceEach('this.freeTextures[A].push(e),this.numFreeTextures++,this.numUsedTextures--;',
    'this.freeTextures[A].push(e),this.numFreeTextures++,this.numUsedTextures--;' +
    'window.__texPoolFree&&window.__texPoolFree(this,t,1);', 2, '貼圖歸還');
replaceEach('var a=this.freeTextures[i].shift();return this.usedTextures[i].push(a),a}',
    'var a=this.freeTextures[i].shift();window.__texPoolFree&&window.__texPoolFree(this,e,-1);return this.usedTextures[i].push(a),a}',
    2, '貼圖借出');
// 學完一筆後釋放那一筆的特徵（以前每學一筆漏一塊）
const FREE = ';try{f&&"function"==typeof f.dispose&&!f.isDisposed&&f.dispose()}catch(_e){}';
const WARN = '}catch(_e){console.warn("[ml2scratch] training failed:"';
replaceEach(',e.updateCounts()' + WARN, ',e.updateCounts()' + FREE + WARN, 3, '學習標籤 1–3 釋放特徵');
replaceEach(',o.updateCounts()' + WARN, ',o.updateCounts()' + FREE + WARN, 1, '學習指定標籤釋放特徵');
console.log('  貼圖池：閒置超過上限就還給顯示卡（兩份 tfjs）；學完一筆就釋放它的特徵');

// 2. 繪圖環境遺失
replaceEach('t.preventDefault(),delete Je[e]', 't.preventDefault(),delete Je[e],window.__gpuLost&&window.__gpuLost()', 2, '繪圖環境遺失事件');
const GUARD = 'if(window.__gpuLostHint&&window.__gpuLostHint())return;';
replaceEach('try{e.firstTrainingWarning();', 'try{' + GUARD + 'e.firstTrainingWarning();', 3, '學習標籤 1–3');
replaceEach('try{o.firstTrainingWarning();', 'try{' + GUARD + 'o.firstTrainingWarning();', 1, '學習指定標籤');
replaceEach('key:"download",value:function(){if(!this.actionRepeated()){',
    'key:"download",value:function(){if(!this.actionRepeated()){' + GUARD, 1, '下載學習資料');
replaceEach('key:"classify",value:function(){var e=this;if(0!=this.knnClassifier.getNumLabels()){',
    'key:"classify",value:function(){var e=this;if(0!=this.knnClassifier.getNumLabels()){' +
    'if(window.__gpuLostHint&&window.__gpuLostHint(!0))return;', 1, '定時辨識');
console.log('  繪圖環境遺失：提示，ML2Scratch 不再學習、不下載、不辨識');

// ---- 守門 ----
{
    if (count('/*__gpu178__*/') !== 1) throw new Error('1.7.8 helper 應恰好一處');
    if (count('window.__texPoolFree&&window.__texPoolFree(') !== 4) throw new Error('貼圖池應改四處');
    if (count(GUARD) !== 5) throw new Error('學習與下載應擋五處');
    if (count('/*__camhint177__*/') !== 1) throw new Error('缺 1.7.7 攝影機提示');
    if (count('/*__nullfix176__*/') !== 1) throw new Error('缺 1.7.6 載入修補');
    if (!out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('缺 1.6.9 自動儲存 helper');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
