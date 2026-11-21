/*
 * patch-168.js — 1.6.7 候選版（2026-11-07）= patch-167（1.6.6）+ handpose 改在背景執行緒辨識。
 *
 * 原因：HandLandmarker（CPU）在主執行緒同步辨識，慢的電腦一次約 0.25 秒，那段時間 Scratch 畫面
 * 與積木都停住；多模型同開時更明顯（1.6.6 的自動間隔只能讓它不連續卡，單次停頓還在）。
 *
 * 做法：
 *   - app/hand-worker.js（一般 worker＋動態 import）在背景載入 HandLandmarker、辨識、回傳 21 點比例座標。
 *   - 主執行緒每次只做 createImageBitmap(攝影機畫面) 並轉移給 worker（實測每張約 0.2 ms），
 *     收到結果再乘上畫面寬高寫回 o.landmarks（積木讀的地方不變）。
 *   - 間隔：每次辨識完固定等 33 ms／作品設定（同 1.5.x；2026-11-07 使用者裁定，老師反映 1.5.2 比較跟手）。
 *     worker 不在主執行緒，所以不再用 1.6.6 的「至少等上一次辨識的時間」；主執行緒後備路線仍保留那條保護。
 *   - facemesh 預設節流 100 → 50 ms（同一裁定；1.5.x 不節流約 24 次/秒，1.6.6 約 5 次/秒）。
 *   - 一個 worker 全程共用（window.__hlmW）；重新開啟攝影機用既有的 __handSeq 讓舊迴圈自己結束，
 *     晚到的舊結果丟掉。
 *   - 後備：不能建 worker、worker 啟動失敗或 30 秒沒準備好、或連續 3 張畫面 5 秒沒回應
 *     → 設 window.__handNoWorker，改回 1.6.6 的主執行緒辨識（原程式碼原封不動）。
 *   - o.handpose.model 是一個代理物件，detectForVideo(畫面, id) 就是「送進 worker」：
 *     既有 e2e 包原型上的 detectForVideo 計次，不用改就能數到推論次數與模型數。
 *
 * 用法：node patch-168.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-168.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-167-for-168-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-167.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const indexOfOnce = function (hay, needle, label) {
    const first = hay.indexOf(needle);
    if (first < 0) throw new Error(label + '：找不到錨點');
    if (hay.indexOf(needle, first + 1) >= 0) throw new Error(label + '：錨點不唯一');
    return first;
};

// ---- 1. worker 管理（放在 bundle 最前面）----
{
    const helper = '(function(){' +
        // 代理模型：detectForVideo(畫面, id) 就是把畫面轉移給 worker
        'var WP={detectForVideo:function(bm,id){this.w.postMessage({type:"frame",id:id,bitmap:bm},[bm])}};' +
        'window.__handWorker=function(){return window.__hlmW=window.__hlmW||new Promise(function(res,rej){var w;' +
        'try{w=new Worker("hand-worker.js")}catch(_e){return rej(_e)}' +
        'var to=setTimeout(function(){try{w.terminate()}catch(_e){}rej(new Error("worker init timeout"))},3e4);' +
        'w.onerror=function(ev){clearTimeout(to);try{w.terminate()}catch(_e){}rej(new Error(ev&&ev.message||"worker error"))};' +
        'w.onmessage=function(ev){var d=ev.data||{};' +
        'if("ready"===d.type){clearTimeout(to);w.onerror=null;var m=Object.create(WP);m.w=w;m.cbs={};m.initMs=d.initMs;' +
        'w.onmessage=function(e2){var r=e2.data||{},cb=m.cbs[r.id];cb&&(delete m.cbs[r.id],cb(r))};' +
        'console.log("[handpose] worker ready ("+d.initMs+" ms)");res(m)}' +
        'else if("error"===d.type){clearTimeout(to);try{w.terminate()}catch(_e){}rej(new Error(d.message))}}})}' +
        '})();\n';
    out = helper + out;
    console.log('  handpose worker 管理已插入');
}

// ---- 2. detectHand：先試 worker，不行再走原本的主執行緒 ----
{
    const mainStart = 'window.__hlmP=window.__hlmP||import("./cdn/alt-models/tasks-vision/vision_bundle.mjs")';
    const mainEnd = '.catch(function(_e){console.warn("[handpose] HandLandmarker init failed:",_e&&_e.message)})';
    const a = indexOfOnce(out, mainStart, 'handpose 主執行緒起點');
    const b = out.indexOf(mainEnd, a);
    if (b < 0) throw new Error('handpose 主執行緒終點：找不到錨點');
    const mainCode = out.slice(a, b + mainEnd.length);
    if (!mainCode.includes('lm.detectForVideo(_v,_clock)')) throw new Error('handpose 主執行緒區段內容不對');

    const iv = 'null!=o.handpose.predictInterval?o.handpose.predictInterval:null!=window.__mlPredictInterval?window.__mlPredictInterval:33';
    const workerCode =
        'var _main=function(){' + mainCode + '};' +
        'if(window.__handNoWorker||"undefined"==typeof Worker||"undefined"==typeof createImageBitmap)return void _main();' +
        'window.__handWorker().then(function(m){if(o.__handSeq!==_seq)return;' +
        'o.handpose={video:_v,model:m,removeAllListeners:function(){}};console.log("[handpose] HandLandmarker (worker) attached");' +
        'var st=window.__handStats=window.__handStats||{n:0,id:0};st.mode="worker";var _miss=0;' +
        'var _alive=function(){return o.__handSeq===_seq&&o.handpose&&o.handpose.video===_v};' +
        'var _iv=function(){return ' + iv + '};' +
        'var _step=function(){if(!_alive())return;' +
        'if(!(_v.videoWidth>0&&_v.readyState>=2))return void setTimeout(_step,_iv());' +
        'createImageBitmap(_v).then(function(bm){if(!_alive())return void bm.close();' +
        'var id=++st.id,done=!1;' +
        // 看門狗：5 秒沒回這張就丟掉；連續 3 張 → 改回主執行緒
        'var wd=setTimeout(function(){if(done)return;done=!0;delete m.cbs[id];' +
        'if(++_miss>=3){console.warn("[handpose] worker not responding — switching to main thread");window.__handNoWorker=!0;if(_alive()){o.handpose=null;_main()}}' +
        'else setTimeout(_step,_iv())},5e3);' +
        'm.cbs[id]=function(r){if(done)return;done=!0;clearTimeout(wd);_miss=0;if(!_alive())return;' +
        'r.err&&console.warn("[handpose] detect failed:",r.err);' +
        'if(r.lmks){var W=_v.videoWidth,H=_v.videoHeight;o.landmarks=r.lmks.map(function(p){return[p[0]*W,p[1]*H,p[2]*W]})}' +
        'st.n++;st.lastMs=r.ms;window.__handLastMs=r.ms;setTimeout(_step,_iv())};' +
        'm.detectForVideo(bm,id)}).catch(function(_e){console.warn("[handpose] frame capture failed:",_e&&_e.message);setTimeout(_step,_iv())})};' +
        '_step()}).catch(function(_e){console.warn("[handpose] worker unavailable, using main thread:",_e&&_e.message);' +
        'window.__handNoWorker=!0;window.__hlmW=null;o.__handSeq===_seq&&_main()})';
    out = out.slice(0, a) + workerCode + out.slice(b + mainEnd.length);
    console.log('  handpose 改在背景執行緒辨識（失敗時退回主執行緒）');
}

// ---- 3. facemesh 預設節流 100 → 50 ms（作品／window.__mlPredictInterval 設定仍優先）----
{
    const fmLoop = 'this.emit("face",a),!this.video){e.next=12;break}return e.abrupt("return",function(_g){return h.nextFrame().then((function(){return new Promise((function(_d){' +
        'setTimeout(_d,null!=r.predictInterval?r.predictInterval:null!=window.__mlPredictInterval?window.__mlPredictInterval:100)';
    const a = indexOfOnce(out, fmLoop, 'facemesh 迴圈節流');
    out = out.slice(0, a) + fmLoop.slice(0, -4) + '50)' + out.slice(a + fmLoop.length);
    console.log('  facemesh 預設節流改 50 ms');
}

// ---- 4. 存檔等待視窗（2026-11-11 使用者裁定，老師回報存檔延遲時學生一直重複按儲存造成當機）----
// 「檔案 → 下載到你的電腦」：打包作品期間顯示等待視窗並擋住重複點擊與鍵盤；打包完才交給系統存檔視窗。
// 檔案真的寫完後，main.js 的 will-download 會呼叫 window.__saveDone 顯示「已儲存」提示（ML2 學習資料下載也會）。
// 給老師與學生看的文字（措辭改這裡）
const SAVE_TEXT = {
    saving: '作品儲存中，請稍候…',
    savingSub: '作品比較大時需要多等一下。\n請不要重複按儲存，也不要關閉程式。',
    done: '已儲存：{name}',
    fail: '儲存沒有完成，請再存一次。',
};
{
    const saveHelper = '(function(){if(typeof window==="undefined"||window.__saveWait)return;var T=' + JSON.stringify(SAVE_TEXT) + ';window.__saveText=T;' +
        'window.__saveWait=function(){' +
            'var bg=document.createElement("div");bg.setAttribute("data-save-wait","");' +
            'bg.style.cssText="position:fixed;inset:0;z-index:2147483645;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;font-family:Microsoft JhengHei,Noto Sans TC,sans-serif";' +
            'var box=document.createElement("div");box.setAttribute("role","alertdialog");box.setAttribute("aria-modal","true");box.setAttribute("aria-busy","true");' +
            'box.style.cssText="background:#fff;color:#222;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.35);padding:22px 26px;max-width:400px;width:calc(100% - 48px);line-height:1.6;display:flex;gap:16px;align-items:center";' +
            'var sp=document.createElement("div");sp.style.cssText="flex:none;width:30px;height:30px;border-radius:50%;border:4px solid #ddd;border-top-color:#855cd6";' +
            // transform 動畫在合成執行緒跑，主執行緒忙著打包時圈圈仍會轉
            'try{sp.animate([{transform:"rotate(0deg)"},{transform:"rotate(360deg)"}],{duration:900,iterations:Infinity})}catch(_e){}' +
            'var tx=document.createElement("div"),h=document.createElement("div"),p=document.createElement("div");' +
            'h.textContent=T.saving;h.style.cssText="font-size:18px;font-weight:700;margin-bottom:6px";' +
            'p.textContent=T.savingSub;p.style.cssText="font-size:14.5px;white-space:pre-line;color:#333";' +
            'tx.appendChild(h);tx.appendChild(p);box.appendChild(sp);box.appendChild(tx);bg.appendChild(box);' +
            // 1.6.8：確認對話框（patch-165，蓋在等待視窗上面，例如存檔中按關閉）開著時放行按鍵，
            // 否則 Enter 按不到確認框的按鈕。確認框自己會擋住按鍵不往下傳。
            'var key=function(ev){if(document.querySelector("[data-ask-confirm]"))return;ev.preventDefault();ev.stopPropagation()};document.addEventListener("keydown",key,true);' +
            '(document.body||document.documentElement).appendChild(bg);' +
            'var t0=Date.now(),closed=false;' +
            // 至少顯示 0.4 秒（小作品不要閃一下就消失）
            'var close=function(){if(closed)return;closed=true;clearTimeout(wd);setTimeout(function(){document.removeEventListener("keydown",key,true);bg.parentNode&&bg.parentNode.removeChild(bg)},Math.max(0,400-(Date.now()-t0)))};' +
            // 保險：打包 2 分鐘還沒回來就放開畫面，讓學生可以再試
            'var wd=setTimeout(function(){window.__saving=false;close();try{alert(T.fail)}catch(_e){}},12e4);' +
            'return close};' +
        'window.__saveDone=function(state,name){try{if(state==="completed")alert(T.done.replace("{name}",name||""));else if(state==="interrupted")alert(T.fail)}catch(_e){}};' +
        '})();\n';
    const oldSave = '{key:"downloadProject",value:function(){var e=this;this.props.saveProjectSb3().then((function(t){e.props.onSaveFinished&&e.props.onSaveFinished(),Hi(e.props.projectFilename,t)}))}}';
    const newSave = '{key:"downloadProject",value:function(){var e=this;if(window.__saving)return;window.__saving=!0;' +
        'var _c=window.__saveWait?window.__saveWait():null,_end=function(){window.__saving=!1;_c&&_c()};' +
        // 先讓等待視窗畫出來，再開始打包（打包前段是同步的，會卡住畫面）
        'setTimeout((function(){var _p;try{_p=e.props.saveProjectSb3()}catch(_e){_p=Promise.reject(_e)}' +
        // 1.6.8：先關遮罩、__saving 歸零，再呼叫 onSaveFinished；它丟例外也不能卡住遮罩，檔案照樣交給下載
        '_p.then((function(t){if(!window.__saving)return;_end();try{e.props.onSaveFinished&&e.props.onSaveFinished()}catch(_x){console.error("[save] onSaveFinished failed:",_x&&_x.message)}Hi(e.props.projectFilename,t)}),' +
        '(function(_e){console.error("[save] failed:",_e&&_e.message);if(!window.__saving)return;_end();try{alert(window.__saveText.fail)}catch(_x){}}))}),60)}}';
    const a = indexOfOnce(out, oldSave, '下載作品');
    out = saveHelper + out.slice(0, a) + newSave + out.slice(a + oldSave.length);
    console.log('  存檔等待視窗已加入');
}

// ---- 5. ML2Scratch 學習資料存讀修正（2026-11-11）----
// 重設過「不是最後建立」的標籤後，KNN 內部類別編號會有缺號（例："1","2"）。
// 原本下載時照缺號寫檔，上傳時卻用 0…n-1 的位置去查 → TypeError 沒人接，畫面沒有任何提示、資料全不見。
//  (a) 下載：寫檔前把編號重排成 0…n-1（存出來的檔拿到 1.6.2～1.6.6 也讀得進去）。
//  (b) 上傳：先重排（舊版存的缺號檔也救得回來）、每個類別都檢查特徵維度與資料長度、
//      通過後先清空現有學習資料再載入；載入失敗要跳提示。
// 給老師與學生看的文字（措辭改這裡）
const ML2_LOAD_FAIL_MSG = '學習資料載入失敗：檔案內容不完整或不是學習資料檔。請確認選的是「下載學習資料」存下來的 .json 檔。';
{
    const _m = out.match(/_F!==_X\)\{alert\(("(?:[^"\\]|\\.)*")\)/);
    if (!_m) throw new Error('找不到 patch-164 的學習資料守門');
    const ML2_INCOMPATIBLE_MSG = JSON.parse(_m[1]);
    const saveAnchor = 'n=Object.keys(o).map((function(e){var t=o[e];return t?t.dataSync():null})),';
    const a = indexOfOnce(out, saveAnchor, 'ML2 下載學習資料');
    out = out.slice(0, a) + 'o=Object.keys(o).reduce((function(_a,_k,_j){return _a[_j]=o[_k],_a}),{}),' + out.slice(a);

    const loadOld = 'e.knnClassifier.load(o,(function(){console.log("uploaded!"),e.updateCounts(),alert(h.uploaded[e.locale])}))}';
    const guard = 'console.warn("[ml2scratch] incompatible dataset: "+_F+" != "+_X);return}';
    const b = indexOfOnce(out, guard + loadOld, 'ML2 上傳學習資料（patch-164 守門之後）');
    const loadNew =
        'var _bad=function(_m){console.warn("[ml2scratch] load failed:",_m);alert(' + JSON.stringify(ML2_LOAD_FAIL_MSG) + ')};' +
        'if(!_ds||"object"!=typeof _ds||!Array.isArray(o.tensors))return void _bad("no dataset/tensors");' +
        'var _nd={},_nt=[],_ks=Object.keys(_ds);' +
        'for(var _j=0;_j<_ks.length;_j++){var _d=_ds[_ks[_j]],_t=o.tensors[_j];if(!_d||!_t)continue;' +
            'var _sh=_d.shape;if(!_sh||2!==_sh.length)return void _bad("bad shape");' +
            'if(_sh[1]!==_X){alert(' + JSON.stringify(ML2_INCOMPATIBLE_MSG) + ');console.warn("[ml2scratch] incompatible dataset: "+_sh[1]+" != "+_X);return}' +
            'if(Object.keys(_t).length!==_sh[0]*_sh[1])return void _bad("tensor length");' +
            '_nd[_nt.length]=_d;_nt.push(_t)}' +
        'if(!_nt.length)return void _bad("empty");' +
        'o={dataset:_nd,tensors:_nt};' +
        'try{e.knnClassifier.clearAllLabels()}catch(_e){}' +
        'var _lp;try{_lp=e.knnClassifier.load(o,(function(){console.log("uploaded!"),e.updateCounts(),alert(h.uploaded[e.locale])}))}catch(_e){_lp=Promise.reject(_e)}' +
        '_lp&&_lp.catch&&_lp.catch((function(_e){try{e.knnClassifier.clearAllLabels(),e.updateCounts()}catch(_x){}_bad(_e&&_e.message)}))}';
    out = out.slice(0, b + guard.length) + loadNew + out.slice(b + guard.length + loadOld.length);
    // 選到不是 JSON 的檔：原本 JSON.parse 丟例外、沒有任何提示
    const parseOld = 'o.onload=function(t){var o=JSON.parse(t.target.result);var _ds=';
    const c = indexOfOnce(out, parseOld, 'ML2 上傳讀檔');
    out = out.slice(0, c) + 'o.onload=function(t){var o;try{o=JSON.parse(t.target.result)}catch(_e){console.warn("[ml2scratch] load failed: not json");alert(' + JSON.stringify(ML2_LOAD_FAIL_MSG) + ');return}var _ds=' + out.slice(c + parseOld.length);
    console.log('  ML2Scratch 學習資料存讀修正已加入');
}

// ---- 守門 ----
{
    if (out.split('e.knnClassifier.clearAllLabels()').length - 1 !== 2 || out.split('_a[_j]=o[_k]').length - 1 !== 1) throw new Error('ML2 學習資料存讀修正不完整');
    if (out.split('new Worker("hand-worker.js")').length - 1 !== 1) throw new Error('worker 建立應恰好一處');
    if (out.split('lm.detectForVideo(_v,_clock)').length - 1 !== 1) throw new Error('主執行緒後備路線應恰好一處');
    if (out.split('window.__camSkip(this,').length - 1 !== 3) throw new Error('缺 1.6.6 開啟攝影機防重入');
    if (!out.includes('__skR.destroySkin(id)')) throw new Error('缺 1.6.6 釋放造型');
    if (!out.includes('window.__askConfirm')) throw new Error('缺 1.6.5 確認視窗');
    if (out.split('window.__saveWait?window.__saveWait():null').length - 1 !== 1) throw new Error('存檔等待視窗應恰好一處');
    if (out.split('var key=function(ev){if(document.querySelector("[data-ask-confirm]"))return;ev.preventDefault();ev.stopPropagation()}').length - 1 !== 1) throw new Error('存檔遮罩放行確認框按鍵應恰好一處');
    if (out.split('bg.setAttribute("data-ask-confirm","")').length - 1 !== 1) throw new Error('確認對話框的 data-ask-confirm 標記應恰好一處');
    if (out.split('_end();try{e.props.onSaveFinished&&e.props.onSaveFinished()}catch(_x){').length - 1 !== 1) throw new Error('存檔完成先關遮罩應恰好一處');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
