/*
 * patch-142d.js — 把 1.4.7 的「鏡頭關閉再開啟」修補（Bug 1 + Bug 2）移植到乾淨的
 * 1.4.2 bundle 上，產出 1.4.2-d 用的 lib.min.js。刻意「不」移植 1.4.7 裡的其他東西：
 * 打字節流（__lastEditTs）與 script-aware 帽子觸發都被剝除。
 *
 * 用法：node patch-142d.js <輸出路徑>
 * 輸入：backups/lib.min.js.bak-pre143（乾淨 1.4.2）
 *       backups/lib.min.js.bak-pre142b（1.4.7，修補的出處）
 * 每一個替換的錨點都必須在目標裡恰好出現一次，否則整個腳本失敗，不產出任何檔案。
 *
 * 區段對照（來自 1.4.6→1.4.7 的位元組級 diff，重放驗證 100% 重現 1.4.7）：
 *   helpers    window.__waitVideoFrames / window.__mlReadyInput（前置到檔案開頭）
 *   ml2scratch addExample1/2/3、train：整個函式換成 1.4.7 版（含其 try/catch）
 *   ml2scratch classify：只嫁接鏡頭重綁 + 影格檢查，保留 1.4.2 原本的 startHats
 *   ml2scratch enableVideo 綁定、facemesh/handpose detect 重寫、videoToggle 防護：
 *              以 80 字元前後文錨定的原樣替換（region 8/10/11/12/13/14）
 *
 * 2026-08-18 加入（1.4.2-f）：camBootstrap 純音訊放行——音效錄製的
 * getUserMedia({audio:true}) 不能進「無影格就重試」守門，否則麥克風軌道會被
 * 停掉後才回傳（實測 14 秒拿到 ended 軌道＝老師回報的「無法錄音」）。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-142d.js <輸出路徑>'); process.exit(1); }

const CLEAN = fs.readFileSync(path.join(__dirname, 'backups', 'lib.min.js.bak-pre143'), 'utf8');
const FIXED = fs.readFileSync(path.join(__dirname, 'backups', 'lib.min.js.bak-pre142b'), 'utf8');

const indexOfOnce = function (hay, needle, label) {
    const first = hay.indexOf(needle);
    if (first < 0) throw new Error(label + '：找不到錨點');
    if (hay.indexOf(needle, first + 1) >= 0) throw new Error(label + '：錨點不唯一');
    return first;
};

let out = CLEAN;
const spliceOnce = function (needle, replacement, label) {
    const at = indexOfOnce(out, needle, label);
    out = out.slice(0, at) + replacement + out.slice(at + needle.length);
    console.log('  替換 ' + label + '（' + needle.length + ' → ' + replacement.length + ' 字元）');
};

// 抽出 {key:"NAME",value:function...{...}} 成員（大括號配對，跳過字串字面值）。
const member = function (src, name, want, label) {
    const tag = '{key:"' + name + '",value:function';
    const hits = [];
    let from = 0;
    for (;;) {
        const start = src.indexOf(tag, from);
        if (start < 0) break;
        let j = src.indexOf('{', start + tag.length);
        let depth = 0;
        for (;;) {
            const ch = src[j];
            if (ch === '"' || ch === "'") {
                const q = ch;
                j++;
                while (src[j] !== q) { if (src[j] === '\\') j++; j++; }
            } else if (ch === '{') depth++;
            else if (ch === '}') { depth--; if (depth === 0) break; }
            j++;
        }
        hits.push(src.slice(start, j + 1));
        from = start + 1;
    }
    const matched = hits.filter(want);
    if (matched.length !== 1) throw new Error(label + '：命中 ' + matched.length + ' 個（要恰好 1 個）');
    return matched[0];
};

// ---- 1. ml2scratch：addExample1/2/3 與 train 整個換成 1.4.7 版 ----
for (const name of ['addExample1', 'addExample2', 'addExample3']) {
    const original = member(CLEAN, name, () => true, '1.4.2 ' + name);
    const fixed = member(FIXED, name, t => t.includes('__mlReadyInput'), '1.4.7 ' + name);
    spliceOnce(original, fixed, 'ml2scratch ' + name);
}
{
    const original = member(CLEAN, 'train', t => t.includes('e.LABEL'), '1.4.2 train(ml2scratch)');
    const fixed = member(FIXED, 'train', t => t.includes('__mlReadyInput'), '1.4.7 train(ml2scratch)');
    spliceOnce(original, fixed, 'ml2scratch train');
}

// ---- 2. ml2scratch classify：只嫁接鏡頭部分 ----
{
    const original = member(CLEAN, 'classify', t => t.includes('getNumLabels'), '1.4.2 classify(ml2scratch)');
    const fixed = member(FIXED, 'classify', t => t.includes('getNumLabels'), '1.4.7 classify(ml2scratch)');
    const headStart = fixed.indexOf('getNumLabels()){') + 'getNumLabels()){'.length;
    const headEnd = fixed.indexOf('this.knnClassifier.classify(t,');
    if (headStart < 16 || headEnd < 0) throw new Error('classify：抓不到 1.4.7 的鏡頭區段');
    const cameraHead = fixed.slice(headStart, headEnd);
    if (!cameraHead.includes('videoWidth>0')) throw new Error('classify：鏡頭區段內容不對');
    if (cameraHead.includes('__lastEditTs')) throw new Error('classify：混入了打字節流，不該發生');
    const seam = '{var t=this.featureExtractor.infer(this.input);this.knnClassifier.classify(';
    indexOfOnce(original, seam, 'classify 接縫');
    const ported = original.replace(seam, '{' + cameraHead + 'this.knnClassifier.classify(');
    spliceOnce(original, ported, 'ml2scratch classify（僅鏡頭部分）');
}

// ---- 3. 前後文錨定的原樣區段（facemesh / handpose / enableVideo 綁定 / videoToggle）----
const REGIONS = [
 {
  "id": "8",
  "ctxBefore": "deo.disableVideo():(this.runtime.ioDevices.video.enableVideo().then((function(){",
  "old": "t.input=t.runtime.ioDevices.video.provider.video",
  "neu": "window.__mlReadyInput(t).then((function(i){i||console.warn(\"[ml2scratch] camera restarted but produced no frames\")}))",
  "ctxAfter": "})),this.runtime.ioDevices.video.mirror=\"on\"===o)}},{key:\"setVideoTransparency\","
 },
 {
  "id": "10+11",
  "ctxBefore": "s,e),this.runtime=t,this.landmarks=[],this.ratio=.75,this.detectHand=function(){",
  "old": "o.video=o.runtime.ioDevices.video.provider.video,o.handpose=u.handpose(o.video,(function(){console.log(\"Model loaded!\")})),o.handpose.on(\"predict\",(function(e){e.forEach((function(e){o.landmarks=e.landmarks}))})",
  "neu": "var _v=o.runtime.ioDevices.video.provider.video;o.video=_v;var _h=function(e){e.forEach((function(e){o.landmarks=e.landmarks}))};setTimeout((function(){window.__waitVideoFrames(_v,(function(){if(!_v||!(_v.videoWidth>0))return void console.warn(\"[handpose] no camera picture available — model not started\");if(o.handpose&&o.handpose.model){o.handpose.video=_v,o.handpose.removeAllListeners(\"predict\"),o.handpose.on(\"predict\",_h);try{o.handpose.predict(),console.log(\"[handpose] re-attached to the restarted camera\")}catch(_e){console.warn(\"[handpose] restart failed:\",_e&&_e.message)}}else o.handpose=u.handpose(_v,(function(){console.log(\"Model loaded!\")})),o.handpose.on(\"predict\",_h)}))}),150",
  "ctxAfter": ")},this.runtime.ioDevices.video.enableVideo().then(this.detectHand),this.runtime"
 },
 {
  "id": "12+13",
  "ctxBefore": "(this,e),this.runtime=t,this.faces=[],this.ratio=.75,this.detectFace=function(){",
  "old": "o.video=o.runtime.ioDevices.video.provider.video,console.log(c.please_wait[o._locale]),o.facemesh=u.facemesh(o.video,(function(){console.log(\"Model loaded!\")})),o.facemesh.on(\"predict\",(function(e){e.length<o.faces.length&&o.faces.splice(e.length),e.forEach((function(e,t){o.faces[t]={keypoints:e.scaledMesh}}))})",
  "neu": "var _v=o.runtime.ioDevices.video.provider.video;o.video=_v,console.log(c.please_wait[o._locale]);var _h=function(e){e.length<o.faces.length&&o.faces.splice(e.length),e.forEach((function(e,t){o.faces[t]={keypoints:e.scaledMesh}}))};setTimeout((function(){window.__waitVideoFrames(_v,(function(){if(!_v||!(_v.videoWidth>0))return void console.warn(\"[facemesh] no camera picture available — model not started\");if(o.facemesh&&o.facemesh.model){o.facemesh.video=_v,o.facemesh.removeAllListeners(\"predict\"),o.facemesh.on(\"predict\",_h);try{o.facemesh.predict(),console.log(\"[facemesh] re-attached to the restarted camera\")}catch(_e){console.warn(\"[facemesh] restart failed:\",_e&&_e.message)}}else o.facemesh=u.facemesh(_v,(function(){console.log(\"Model loaded!\")})),o.facemesh.on(\"predict\",_h)}))}),150",
  "ctxAfter": ")},this.runtime.ioDevices.video.enableVideo().then(this.detectFace),this.runtime"
 },
 {
  "id": "14",
  "ctxBefore": "VIDEO_STATE;\"off\"===t?(this.runtime.ioDevices.video.disableVideo(),this.facemesh",
  "old": ".video=null):(",
  "neu": "&&(this.facemesh.video=null)):(this.facemesh&&",
  "ctxAfter": "this.facemesh.removeAllListeners(\"predict\"),this.runtime.ioDevices.video.enableV"
 }
];
for (const region of REGIONS) {
    const anchor = region.ctxBefore + region.old + region.ctxAfter;
    const replacement = region.ctxBefore + region.neu + region.ctxAfter;
    spliceOnce(anchor, replacement, 'region ' + region.id);
}

// ---- 3.4 handpose／facemesh 辨識迴圈：節流＋只留一條（2026-10-16）----
// 老師回報：學生作品加一個「定位到 手腕 x/y」就整個卡死、連存檔都卡住。兩個原因：
//  (a) ml5 迴圈 predict→nextFrame→predict 每個畫面都推論（實測 ~60 次/秒）。
//      1.4.6 起的 100ms 節流和打字節流寫在同一個 setTimeout，上面剝打字節流時
//      一起掉了；這裡只補回基本節流（instance.predictInterval > window.__mlPredictInterval > 100ms）。
//  (b) 模型好了之後每執行一次「開啟攝影機」就再呼叫一次 predict()＝多一條永不
//      停止的迴圈（4 次開啟實測 120~190 次/秒）。迴圈改帶世代編號，重新開啟時
//      編號 +1，舊迴圈下一輪對不上就結束。模型載入中又開啟時不再另建一個模型。
// 驗證：e2e/camera-on-loops.js。
for (const kind of [{ obj: 'handpose', ev: 'hand' }, { obj: 'facemesh', ev: 'face' }]) {
    spliceOnce(
        'this.emit("' + kind.ev + '",a),!this.video){e.next=12;break}return e.abrupt("return",' +
        'h.nextFrame().then((function(){return r.predict()})));',
        'this.emit("' + kind.ev + '",a),!this.video){e.next=12;break}return e.abrupt("return",' +
        'function(_g){return h.nextFrame().then((function(){return new Promise((function(_d){' +
        'setTimeout(_d,null!=r.predictInterval?r.predictInterval:null!=window.__mlPredictInterval?' +
        'window.__mlPredictInterval:100)}))})).then((function(){return r.__loopGen===_g?r.predict():void 0}))}' +
        '(r.__loopGen));',
        kind.obj + ' 迴圈節流＋世代');
    spliceOnce(
        'try{o.' + kind.obj + '.predict(),console.log("[' + kind.obj + '] re-attached',
        'try{o.' + kind.obj + '.__loopGen=(o.' + kind.obj + '.__loopGen||0)+1,o.' + kind.obj +
        '.predict(),console.log("[' + kind.obj + '] re-attached',
        kind.obj + ' 重新開啟換世代');
    spliceOnce(
        '}else o.' + kind.obj + '=u.' + kind.obj + '(_v,',
        '}else if(o.' + kind.obj + '){o.' + kind.obj + '.video=_v,o.' + kind.obj +
        '.removeAllListeners("predict"),o.' + kind.obj + '.on("predict",_h)}else o.' + kind.obj +
        '=u.' + kind.obj + '(_v,',
        kind.obj + ' 載入中不重建模型');
}

// ---- 3.5 camBootstrap：純音訊請求不進「無影格重試」守門 ----
// 守門員拿 <video> 元素等影格，音訊串流永遠等不到 → 停掉軌道重試五次後回傳
// 死串流。沒有 video 的請求直接交給原始 getUserMedia（仍 remember 以便關閉時釋放）。
spliceOnce(
    'md.getUserMedia=function(c){var attempt=0;',
    'md.getUserMedia=function(c){if(!c||!c.video)return orig(c).then(remember);var attempt=0;',
    'camBootstrap 純音訊放行');

// （2026-09-23 撤回：原 3.6「隱藏 setRatio 積木」依使用者指示移除，積木回到清單。）

// ---- 3.7 window.alert → 非阻塞頁內 toast ----
// 原生 alert 關閉後 document.hasFocus() 卡 false，文字插入與 IME 組字全滅
// （老師回報「訓練後無法輸入中英文」；真鍵盤重現於 test-alert-fix.js）。
// ml2scratch 的首次訓練警告/上傳成功/選檔提醒三處 alert 全中。訊息改 toast 顯示。
{
    if (out.includes('data-ml-toast')) throw new Error('alert toast：已存在，不該發生');
    const toast =
        ';(function(){try{window.alert=function(m){try{console.log("[alert\\u2192toast]",m);' +
        'var d=document.createElement("div");d.setAttribute("data-ml-toast","1");d.textContent=String(m);' +
        'd.style.cssText="position:fixed;top:16px;left:50%;transform:translateX(-50%);max-width:70%;' +
        'background:rgba(40,44,52,.95);color:#fff;padding:12px 20px;border-radius:8px;' +
        'font:14px/1.6 sans-serif;z-index:2147483647;box-shadow:0 4px 16px rgba(0,0,0,.35);white-space:pre-wrap";' +
        '(document.body||document.documentElement).appendChild(d);' +
        'setTimeout(function(){try{d.remove()}catch(e){}},6e3)}catch(e){}}}catch(e){}})();';
    out = toast + out;
    console.log('  前置 window.alert → toast（' + toast.length + ' 字元）');
}

// ---- 3.8 新版 Scratch 存檔相容（1.6.1）----
// Scratch 3.32 存的 sb3 匯入後積木區空白（名稱含 XML 非法字元、control_stop
// 缺 mutation；詳見 app/sb3-compat.js）。把該模組原樣注入 bundle，並在 sb3
// deserialize 一進來就地修補 project.json——e＝json、n＝isSingleSprite。
// 模組自己吞例外，這裡再包一層 try，修補失敗絕不擋載入。
{
    spliceOnce(
        'deserialize:function(e,t,o,n){var A={extensionIDs:new Set,extensionURLs:new Map};e.meta&&e.meta.origin?',
        'deserialize:function(e,t,o,n){var A={extensionIDs:new Set,extensionURLs:new Map};' +
        'try{window.Sb3Compat&&window.Sb3Compat.repairProjectJson(e,n)}catch(_c){}' +
        'e.meta&&e.meta.origin?',
        'sb3 deserialize 掛 Sb3Compat');
    if (out.includes('root.Sb3Compat = factory()')) throw new Error('Sb3Compat：已存在，不該發生');
    const compat = fs.readFileSync(path.join(__dirname, 'app', 'sb3-compat.js'), 'utf8');
    out = ';' + compat + ';\n' + out;
    console.log('  前置 Sb3Compat（' + compat.length + ' 字元）');
}

// ---- 4. 前置共用 helpers ----
const helpers = FIXED.match(
    /window\.__waitVideoFrames=function[\s\S]*?res\(x\.input\.videoWidth>0\?x\.input:null\)\}\)\}\)\};/);
if (!helpers) throw new Error('helpers：在 1.4.7 裡找不到 __waitVideoFrames/__mlReadyInput 定義');
if (out.includes('window.__waitVideoFrames=function')) throw new Error('helpers：定義已存在，不該發生');
out = helpers[0] + out;
console.log('  前置 helpers（' + helpers[0].length + ' 字元）');

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元；1.4.2 原始 ' + CLEAN.length + '）');
