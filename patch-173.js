/*
 * patch-173.js — patch-172（1.7.2 的 bundle）+ 1.7.3 的修正（D-2026-0030）。
 *
 *   A.「標籤數量1～10」沒有資料一律回報 0（取代 D-2026-0026 的空值；空值在 Scratch 的比較裡會讓「> 0」成立）。
 *   B.「每隔[ ]秒標記一次」只改間隔；分類關著時不重新開始。模型載完時也一樣：已經關閉分類就不開計時器。
 *   C. 換作品（載入專案、新建專案）時 ML2Scratch 回到預設：開啟分類、每隔 1 秒、輸入＝攝影機、
 *      沒有辨識結果、學習資料清空。攝影機開關與透明度不動（透明度本來就存在作品裡）。
 *   D.「標籤」還沒有辨識結果時，監看框拿到空字串，才會把作品檔裡存下來的舊值蓋掉；作品讀到的值不變。
 *   E. 選單文字：「從你的電腦挑選」→「載入專案」、「下載到你的電腦」→「儲存專案」（關閉確認視窗的說明同步）。
 *   F. 頁面提供 window.__openProjectFile(base64, 檔名)：主程序拿到作品檔路徑時用，走和選單載入同一條路
 *      （有未存內容先問）。回傳 'ok'／'not-ready'／'busy'／'declined'。
 *
 * 用法：node patch-173.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-173.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-172-for-173-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-172.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const count = (needle) => out.split(needle).length - 1;
const replaceOnce = function (needle, repl, label) {
    if (count(needle) !== 1) throw new Error(label + '：錨點應恰好一處，實際 ' + count(needle));
    out = out.split(needle).join(repl);
};

// ---- A. 標籤數量1～10：一律回報數字 ----
const countReporter = (n) => '{key:"getCountByLabel' + n + '",value:function(){return this.counts&&this.counts[' + n + ']||0}}';
for (let n = 1; n <= 10; n++) {
    replaceOnce('{key:"getCountByLabel' + n + '",value:function(e,u){return this.counts?void 0===this.counts[' + n +
        ']&&u&&u.thread&&u.thread.updateMonitor?0:this.counts[' + n + ']:0}}', countReporter(n), '標籤數量' + n);
}
console.log('  ML2 標籤數量1～10：沒有資料一律回報 0');

// ---- B. 判斷計時器：記住分類是開是關 ----
replaceOnce('this.timer&&clearTimeout(this.timer),"on"===o&&(this.timer=setInterval((function(){t.classify()}),this.interval))',
    'this.__clsOff="on"!==o,this.timer&&clearTimeout(this.timer),"on"===o&&(this.timer=setInterval((function(){t.classify()}),this.interval))', '[開啟／關閉] 分類');
replaceOnce('this.timer&&clearTimeout(this.timer),this.interval=1e3*e.CLASSIFICATION_INTERVAL,this.timer=setInterval((function(){t.classify()}),this.interval)',
    'this.timer&&clearTimeout(this.timer),this.interval=1e3*e.CLASSIFICATION_INTERVAL,this.__clsOff||(this.timer=setInterval((function(){t.classify()}),this.interval))', '每隔[ ]秒標記一次');
replaceOnce('console.log("[featureExtractor] Model Loaded!"),o.timer&&clearInterval(o.timer),o.timer=setInterval((function(){o.classify()}),o.interval)',
    'console.log("[featureExtractor] Model Loaded!"),o.__mlLoaded=!0,o.timer&&clearInterval(o.timer),o.__clsOff||(o.timer=setInterval((function(){o.classify()}),o.interval))', 'ML2 模型載完的計時器');
console.log('  ML2 每隔[ ]秒標記一次：關閉分類時只改間隔');

// ---- C. 換作品：回到預設 ----
replaceOnce('window.__ml2Ext=this,', 'this.runtime.on("PROJECT_LOADED",(function(){o.__resetForProject()})),window.__ml2Ext=this,', 'ML2 擴充建構式');
replaceOnce('{key:"getLabel",value:function(){return this.label}}',
    '{key:"__resetForProject",value:function(){var t=this;' +
    'this.timer&&clearInterval(this.timer);this.timer=null;this.interval=1e3;this.__clsOff=!1;' +
    'this.__mlLoaded&&(this.timer=setInterval((function(){t.classify()}),this.interval));' +
    'try{this.knnClassifier.clearAllLabels()}catch(_e){}' +
    'this.counts=null;this.label=null;this.when_received=!1;for(var k in this.when_received_arr)this.when_received_arr[k]=!1;' +
    'var v=this.runtime.ioDevices.video.provider;v&&v.video&&(this.input=v.video)}},' +
    // ---- D. 標籤：監看框沒有結果時顯示空白 ----
    '{key:"getLabel",value:function(e,u){return null==this.label&&u&&u.thread&&u.thread.updateMonitor?"":this.label}}', '標籤');
console.log('  ML2 換作品時回到預設、清學習資料；「標籤」監看框沒有結果時清空');

// ---- E. 選單文字 ----
replaceOnce('"gui.sharedMessages.loadFromComputerTitle":"從你的電腦挑選"', '"gui.sharedMessages.loadFromComputerTitle":"載入專案"', '選單：載入專案');
replaceOnce('"gui.menuBar.downloadToComputer":"下載到你的電腦"', '"gui.menuBar.downloadToComputer":"儲存專案"', '選單：儲存專案');
replaceOnce('作品已用「檔案 → 下載到你的電腦」存好', '作品已用「檔案 → 儲存專案」存好', '關閉確認視窗的說明');
console.log('  選單文字：載入專案、儲存專案');

// ---- F. 用作品檔開啟 ----
replaceOnce('"handleStartSelectingFileUpload","handleChange","onload","removeFileObjects"]),t}',
    '"handleStartSelectingFileUpload","handleChange","onload","removeFileObjects"]),window.__openProjectFile=function(b,n){return t.__openGiven(b,n)},t}', '載入元件建構式');
replaceOnce('{key:"handleStartSelectingFileUpload",value:function(){this.createFileObjects()}},',
    '{key:"__openGiven",value:function(b,n){var p=this.props;if(!/^SHOWING_/.test(String(p.loadingState)))return"not-ready";if(this.fileToUpload)return"busy";' +
    'var s=atob(b),u=new Uint8Array(s.length);for(var i=0;i<s.length;i++)u[i]=s.charCodeAt(i);' +
    'if((p.userOwnsProject||p.projectChanged&&p.isShowingWithoutId)&&!confirm(p.intl.formatMessage(z.a.replaceProjectWarning)))return"declined";' +
    'this.removeFileObjects();this.fileReader=new FileReader;this.fileReader.onload=this.onload;this.fileToUpload=new File([u],n);p.requestProjectUpload(p.loadingState);return"ok"}},' +
    '{key:"handleStartSelectingFileUpload",value:function(){this.createFileObjects()}},', '載入元件');
console.log('  頁面提供 window.__openProjectFile');

// ---- 守門 ----
{
    for (let n = 1; n <= 10; n++) if (count(countReporter(n)) !== 1) throw new Error('標籤數量' + n + ' 應恰好一處');
    if (count('u.thread.updateMonitor?0:') !== 0) throw new Error('還有 1.7.2 的標籤數量寫法');
    if (count('從你的電腦挑選') !== 0 || count('下載到你的電腦') !== 0) throw new Error('還有舊的選單說法');
    if (count('{key:"getCountByLabel",value:function(e){return this.counts&&this.counts[e.LABEL]||0}}') !== 1) throw new Error('缺 1.7.2「標籤數量[ ]」');
    if (count('{key:"getTopConfidenceLabel",value:function(e){var t;for(var o in e)e[o]>0&&(t=o);return t}}') !== 1) throw new Error('辨識取標籤的規則不該被動到');
    if (!out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('缺 1.6.9 自動儲存 helper');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
