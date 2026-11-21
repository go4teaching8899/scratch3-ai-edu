/*
 * patch-167.js — 記憶體與卡頓修正（2026-11-07）= patch-165 +
 *   (1) 換作品時釋放舊作品的造型圖像；(2) 「開啟攝影機」防重入（放在重複無限次裡不會卡死）；
 *   (3) ML2Scratch 每次辨識漏一個張量；(4) facemesh 重新找臉時漏 6 個張量（用越久記憶體越多）。
 *   (5) handpose 自動調整辨識間隔（至少等上一次辨識花的時間，慢電腦不再卡死主執行緒）。
 * 程式內版號 1.6.6（2026-11-07）。
 *
 * 原因：VM 換作品（載入新作品、開新作品）時 runtime.dispose() 只把舊角色從舞台拿掉
 * （destroyDrawable），造型的圖像（renderer 的 skin：SVG／點陣圖的畫布與 GPU 貼圖）
 * 從來沒有 destroySkin，整個 bundle 只有說話泡泡會釋放 skin。所以同一個視窗每開一件作品，
 * 上一件的全部造型就永遠留在記憶體裡（2026-11-07 實測：開 B09 後 174 個 skin，再開 B05 變 233 個）。
 *
 * 做法：dispose 之前先收集舊原始角色（含舞台）全部造型的 skinId，角色拆掉之後逐一 destroySkin。
 * 只動造型的 skin；攝影機畫面、畫筆、說話泡泡的 skin 不是造型，不會被碰到。
 * 新作品的造型在 dispose 之前就建好了，但還沒加進 runtime.targets，所以不會被誤刪。
 *
 * 用法：node patch-167.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-167.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-165-for-167-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-165.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const indexOfOnce = function (hay, needle, label) {
    const first = hay.indexOf(needle);
    if (first < 0) throw new Error(label + '：找不到錨點');
    if (hay.indexOf(needle, first + 1) >= 0) throw new Error(label + '：錨點不唯一');
    return first;
};

// ---- 1. runtime.dispose：換作品時一併釋放舊造型的 skin ----
{
    const anchor = 'key:"dispose",value:function(){this.stopAll(),this.targets.forEach((function(e){e.isOriginal&&e.deleteMonitors()})),this.targets.map(this.disposeTarget,this),';
    const at = indexOfOnce(out, anchor, 'runtime.dispose');
    const repl = 'key:"dispose",value:function(){this.stopAll(),this.targets.forEach((function(e){e.isOriginal&&e.deleteMonitors()}));' +
        'var __skR=this.renderer,__sk=[];' +
        '__skR&&this.targets.forEach((function(e){e.isOriginal&&e.sprite&&e.sprite.costumes&&e.sprite.costumes.forEach((function(c){null!=c.skinId&&__sk.indexOf(c.skinId)<0&&__sk.push(c.skinId)}))}));' +
        'this.targets.map(this.disposeTarget,this),' +
        '__sk.forEach((function(id){try{__skR._allSkins[id]&&__skR.destroySkin(id)}catch(_e){}})),';
    out = out.slice(0, at) + repl + out.slice(at + anchor.length);
    console.log('  換作品時釋放舊造型 skin');
}

// ---- 2. 「開啟攝影機」防重入 ----
// 原本每執行一次，handpose／facemesh 就丟掉舊辨識迴圈、150 ms 後重接一條新的（facemesh 另外馬上
// 多跑一次 predict）。放在「重複無限次」裡時（沒有重畫的迴圈一格畫面會跑上百次），
// handpose 永遠接不上（每秒 0 次推論、延遲 2.5 秒），facemesh 十秒內整個頁面卡死、停止與存檔都沒反應
// （2026-11-07 e2e/camera-on-forever.js 實測 1.6.5）。
// 判斷：攝影機開著、而且這個擴充的辨識已經接在「現在這個」攝影機畫面上（或 10 秒內剛開始接）
// → 只更新翻轉設定就回去。攝影機被關掉（provider.enabled=false）或換了新的畫面元素（重開鏡頭）
// → 照原本流程重接，所以翻轉切換與重開鏡頭後重新接上都不受影響。
{
    const helper = '(function(){window.__camSkip=function(x,st){try{var io=x.runtime.ioDevices.video,p=io.provider,now=performance.now();' +
        'if(p&&p.enabled){var tr=p._track,live=tr&&"live"===tr.readyState;' +
        'if(x.__camVid&&x.__camVid===p.video&&live||!x.__camVid&&x.__camAt&&now-x.__camAt<1e4){io.mirror="on"===st;return!0}}' +
        'x.__camAt=now;x.__camVid=null}catch(_e){}return!1}})();\n';
    out = helper + out;

    const sites = [
        ['handpose 開啟攝影機', 'key:"videoToggle",value:function(e){var t=e.VIDEO_STATE;"off"===t?(this.runtime.ioDevices.video.disableVideo(),this.handpose&&',
            'key:"videoToggle",value:function(e){var t=e.VIDEO_STATE;if("off"!==t&&window.__camSkip(this,t))return;"off"===t?(this.runtime.ioDevices.video.disableVideo(),this.handpose&&'],
        ['facemesh 開啟攝影機', 'key:"videoToggle",value:function(e){var t=e.VIDEO_STATE;"off"===t?(this.runtime.ioDevices.video.disableVideo(),this.facemesh&&',
            'key:"videoToggle",value:function(e){var t=e.VIDEO_STATE;if("off"!==t&&window.__camSkip(this,t))return;"off"===t?(this.runtime.ioDevices.video.disableVideo(),this.facemesh&&'],
        ['ml2 開啟攝影機', 'key:"videoToggle",value:function(e){var t=this,o=e.VIDEO_STATE;"off"===o?this.runtime.ioDevices.video.disableVideo():(this.runtime.ioDevices.video.enableVideo().then((function(){window.__mlReadyInput(t).then((function(i){',
            'key:"videoToggle",value:function(e){var t=this,o=e.VIDEO_STATE;if("off"!==o&&window.__camSkip(this,o))return;"off"===o?this.runtime.ioDevices.video.disableVideo():(this.runtime.ioDevices.video.enableVideo().then((function(){window.__mlReadyInput(t).then((function(i){t.__camVid=i&&"VIDEO"===i.tagName?i:null;'],
        // 辨識接上哪個畫面元素：detect 一開始讀到的 _v
        ['handpose 記下畫面', 'detectHand=function(){var _v=o.runtime.ioDevices.video.provider.video;o.video=_v;',
            'detectHand=function(){var _v=o.runtime.ioDevices.video.provider.video;o.video=_v;o.__camVid=_v;'],
        ['facemesh 記下畫面', 'detectFace=function(){var _v=o.runtime.ioDevices.video.provider.video;o.video=_v,',
            'detectFace=function(){var _v=o.runtime.ioDevices.video.provider.video;o.video=_v,o.__camVid=_v,'],
    ];
    for (const [label, anchor, repl] of sites) {
        const at = indexOfOnce(out, anchor, label);
        out = out.slice(0, at) + repl + out.slice(at + anchor.length);
    }
    console.log('  開啟攝影機防重入（handpose／facemesh／ml2）');
}

// ---- 3. ML2Scratch 每次辨識漏一個張量 ----
// classify 每秒（預設間隔）用 featureExtractor.infer() 取一個特徵張量交給 KNN，分類完沒釋放；
// ml5 KNN 收到一般陣列時自己建的張量也沒釋放（1.6.5-effnet 的 infer 回傳陣列，走這條）。
// 2026-11-07 實測 1.6.5：只開 ML2，每分鐘多 60 個張量。
{
    const sites = [
        ['ML2 classify 釋放特徵',
            't=this.featureExtractor.infer(this.input)}catch(_e){return void console.warn("[ml2scratch] classify skipped:",_e&&_e.message)}this.knnClassifier.classify(t,(function(t,o){',
            't=this.featureExtractor.infer(this.input)}catch(_e){return void console.warn("[ml2scratch] classify skipped:",_e&&_e.message)}var _ft=t;this.knnClassifier.classify(t,(function(t,o){try{_ft&&"function"==typeof _ft.dispose&&!_ft.isDisposed&&_ft.dispose()}catch(_e){}'],
        ['ml5 KNN 釋放自建張量',
            'a=Array.isArray(t)?h.tensor(t):t,e.abrupt("return",y(this.classifyInternal(a,A),i));',
            'a=Array.isArray(t)?h.tensor(t):t,e.abrupt("return",y(function(_own,_p){_own&&_p.then((function(){a.dispose()}),(function(){a.dispose()}));return _p}(Array.isArray(t),this.classifyInternal(a,A)),i));'],
    ];
    for (const [label, anchor, repl] of sites) {
        const at = indexOfOnce(out, anchor, label);
        out = out.slice(0, at) + repl + out.slice(at + anchor.length);
    }
    console.log('  ML2 辨識後釋放特徵張量');
}

// ---- 4. facemesh 重新找臉時漏 6 個張量 ----
// facemesh 追蹤中每 6 格畫面（maxContinuousChecks=5）、或臉跟丟時每一格，會重跑一次 blazeface 找臉。
// 那一段把找到的框換算回原圖座標時，中間的乘法結果（2）、暫時的框（3）和縮放比例 scaleFactor（1）
// 都沒有釋放。2026-11-07 實測 1.6.5：只開 facemesh，每分鐘多 333 個張量；三個模型一起 20 分鐘
// 記憶體 1117 → 1381 MB。做法：換算包進 tf.tidy（回傳的新框保留、中間值清掉），再釋放 scaleFactor。
{
    const anchor = 'const i=n.map((e=>Ll(function(e,t){const o=Object(Q.mul)(e.startPoint,t),n=Object(Q.mul)(e.endPoint,t);return _l(Object(Q.concat2d)([o,n],1))}(e,A))));n.forEach(vl),';
    const repl = 'const i=Object(Q.tidy)((()=>n.map((e=>Ll(function(e,t){const o=Object(Q.mul)(e.startPoint,t),n=Object(Q.mul)(e.endPoint,t);return _l(Object(Q.concat2d)([o,n],1))}(e,A))))));n.forEach(vl),A.dispose(),';
    const at = indexOfOnce(out, anchor, 'facemesh 找臉換算');
    out = out.slice(0, at) + repl + out.slice(at + anchor.length);
    console.log('  facemesh 找臉後釋放暫時張量');
}

// ---- 5. handpose 自動調整辨識間隔（2026-11-07）----
// HandLandmarker 用 CPU、在主執行緒同步跑。原本每次辨識完固定等 33 ms：快的電腦一次約 50 ms，
// 主執行緒六成時間在辨識；CPU 慢 4 倍時一次約 200 ms，畫面剩 8 fps、操作延遲 270 ms，再加別的模型更卡。
// 改成：下一次至少等「這次辨識花的時間」（且不少於原本設定的間隔），主執行緒最多被佔一半。
// 快的電腦行為不變（間隔仍是 33 ms 或作品／老師設定的值），慢的電腦自動放慢。
{
    const sites = [
        ['handpose 量辨識時間',
            'if(_v.videoWidth>0&&_v.readyState>=2){_clock=Math.max(_clock+1,performance.now());try{var r=lm.detectForVideo(_v,_clock);',
            'var _d=0;if(_v.videoWidth>0&&_v.readyState>=2){var _t0=performance.now();_clock=Math.max(_clock+1,performance.now());try{var r=lm.detectForVideo(_v,_clock);'],
        ['handpose 自動間隔',
            'catch(_e){console.warn("[handpose] detect failed:",_e&&_e.message)}}setTimeout(_step,null!=o.handpose.predictInterval?o.handpose.predictInterval:null!=window.__mlPredictInterval?window.__mlPredictInterval:33)};_step()',
            'catch(_e){console.warn("[handpose] detect failed:",_e&&_e.message)}_d=performance.now()-_t0}window.__handLastMs=_d;setTimeout(_step,Math.max(null!=o.handpose.predictInterval?o.handpose.predictInterval:null!=window.__mlPredictInterval?window.__mlPredictInterval:33,_d))};_step()'],
    ];
    for (const [label, anchor, repl] of sites) {
        const at = indexOfOnce(out, anchor, label);
        out = out.slice(0, at) + repl + out.slice(at + anchor.length);
    }
    console.log('  handpose 自動調整辨識間隔');
}

// ---- 守門 ----
{
    if (out.split('__skR.destroySkin(id)').length - 1 !== 1) throw new Error('skin 釋放應恰好一處');
    if (out.split('window.__camSkip(this,').length - 1 !== 3) throw new Error('開啟攝影機防重入應恰好三處');
    if (!out.includes('window.__askConfirm')) throw new Error('缺 1.6.5 確認視窗');
    if (!out.includes('_X=window.__ml2FeatureDim||256')) throw new Error('缺 ML2 守門');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
