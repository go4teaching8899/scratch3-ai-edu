/*
 * patch-177.js — patch-176（1.7.6 的 bundle）+ 兩則提示與攝影機重試（D-2026-0037）。
 *
 *   1. 要不到攝影機（被其他程式或另一個視窗佔用、沒接）時跳提示；失敗的請求不再留在佇列裡，
 *      下一次「開啟攝影機」會重新要（以前失敗一次，要重開程式才會再要）。
 *      攝影機開了但一直沒有畫面時也跳提示。30 秒內只提示一次。
 *   2. 載入的作品有用到 ML2Scratch 時提示「目前沒有學習資料」（換作品會清掉學習資料）。
 *   3. 提示條同時有兩則時上下排開。
 *
 * 文字在 patch-177-text.js。
 * 用法：node patch-177.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { TEXT } = require('./patch-177-text.js');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-177.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-176-for-177-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-176.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const count = (needle) => out.split(needle).length - 1;
const replaceOnce = function (needle, repl, label) {
    if (count(needle) !== 1) throw new Error(label + '：錨點應恰好一處，實際 ' + count(needle));
    out = out.replace(needle, () => repl);
};
const S = JSON.stringify;

// 1a. 攝影機提示 helper（放在 camBootstrap 前面）
const CAM_HINT = '/*__camhint177__*/(function(){var last=0;window.__camFailHint=function(e){try{' +
    'var now=Date.now();if(last&&now-last<3e4)return;last=now;var n=e&&e.name;' +
    'window.alert("NotFoundError"===n||"DevicesNotFoundError"===n?' + S(TEXT.camNotFound) + ':' + S(TEXT.camBusy) + ')' +
    '}catch(_e){}}})();';
replaceOnce('/*__camBootstrap__*/(function(){try{if(window.__camPatchInstalled)return;',
    CAM_HINT + '/*__camBootstrap__*/(function(){try{if(window.__camPatchInstalled)return;',
    '攝影機提示 helper');

// 1b. 要不到攝影機：清掉佇列（下次重新要）＋提示
replaceOnce('.catch((function(e){o._singleSetup=null,o.onError(e)}))',
    '.catch((function(e){o._singleSetup=null,Dh.length=0,window.__camFailHint&&window.__camFailHint(e),o.onError(e)}))',
    '攝影機請求失敗');

// 1c. 開了但沒有畫面
replaceOnce('console.log("[camBootstrap] still no frames after retries, giving up");return remember(stream)',
    'console.log("[camBootstrap] still no frames after retries, giving up");' +
    'window.__camFailHint&&window.__camFailHint({name:"NoFrames"});return remember(stream)',
    '攝影機沒有畫面');
console.log('  攝影機：失敗會提示，下次開啟會重新要攝影機');

// 2. 載入的作品有 ML2Scratch 積木：提示沒有學習資料
replaceOnce('v&&v.video&&(this.input=v.video)}},{key:"getLabel"',
    'v&&v.video&&(this.input=v.video);' +
    'try{var u=!1;this.runtime.targets.forEach(function(g){var b=g&&g.blocks&&g.blocks._blocks,i;' +
    'if(b)for(i in b)b[i]&&"string"==typeof b[i].opcode&&0===b[i].opcode.indexOf("ml2scratch_")&&(u=!0)});' +
    'u&&window.alert(' + S(TEXT.ml2NoData) + ')}catch(_e){}' +
    '}},{key:"getLabel"',
    'ML2Scratch 換作品');
console.log('  ML2Scratch：載入的作品有用到時提示沒有學習資料');

// 3. 提示條上下排開
replaceOnce('(document.body||document.documentElement).appendChild(d);setTimeout(function(){try{d.remove()}catch(e){}},6e3)',
    'var y=16;try{[].forEach.call(document.querySelectorAll("div[data-ml-toast]"),function(o){' +
    'y=Math.max(y,o.getBoundingClientRect().bottom+8)})}catch(e){}d.style.top=y+"px";' +
    '(document.body||document.documentElement).appendChild(d);setTimeout(function(){try{d.remove()}catch(e){}},6e3)',
    '提示條');
console.log('  提示條：兩則同時出現時上下排開');

// ---- 守門 ----
{
    if (count('/*__camhint177__*/') !== 1) throw new Error('攝影機提示 helper 應恰好一處');
    if (count('Dh.length=0') !== 1) throw new Error('攝影機佇列清除應恰好一處');
    if (count(S(TEXT.ml2NoData)) !== 1) throw new Error('ML2Scratch 提示應恰好一處');
    if (count('/*__nullfix176__*/') !== 1) throw new Error('缺 1.7.6 載入修補');
    if (count('else t.counts&&t.counts[e.LABEL]>0&&') !== 1) throw new Error('缺 1.7.5 重置檢查');
    if (!out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('缺 1.6.9 自動儲存 helper');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
