/*
 * patch-164.js — 1.6.4 的 bundle 產生器（2026-10-23）= patch-163 + 兩項修改：
 * (a) handpose／ml5 預設節流 100ms → 33ms；(b) ML2Scratch 載入學習資料時擋掉 1.5.x 實驗版（特徵維度 512）的不相容檔。
 * 以下為 patch-163 原說明：
 *
 * 在 patch-142d.js 的產物（主力比賽版共同基底：鏡頭重啟、錄音放行、toast、
 * sb3 相容、ml5 迴圈節流＋世代）之上「只做一刀」：Handpose2Scratch 的引擎從
 * 2019 ml5.handpose（WebGL，弱內顯機每次推論 50～250ms）換成 MediaPipe
 * HandLandmarker（tasks-vision，CPU/wasm，不碰顯示驅動）。這一刀原封搬自
 * patch-150.js 第 2 段，差別只有迴圈間隔：固定 33ms → 與 ml5 線同一條鏈
 * （instance.predictInterval > window.__mlPredictInterval > 33ms（patch-164）），弱 CPU 不被吃滿。
 *
 * 明確不做：ML2Scratch 特徵擷取器不動（KNN 存檔維持相容）、facemesh 不動。
 * 背景：現場老師 2026-10-22 回報 10/15 版 handpose 卡；使用者裁定只換 handpose。
 *
 * 用法：node patch-164.js <輸出路徑>
 * 需要的資產：app/cdn/alt-models/tasks-vision/{vision_bundle.mjs,hand_landmarker.task,wasm/}
 *（package.json build.files 要帶到；其餘 alt-models 子目錄排除）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-164.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-142line-for-164-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-142d.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const indexOfOnce = function (hay, needle, label) {
    const first = hay.indexOf(needle);
    if (first < 0) throw new Error(label + '：找不到錨點');
    if (hay.indexOf(needle, first + 1) >= 0) throw new Error(label + '：錨點不唯一');
    return first;
};

// ---- Handpose detectHand 本體換引擎（搬自 patch-150 第 2 段，迴圈間隔改節流鏈）----
{
    const tag = 'this.detectHand=function(){';
    const at = indexOfOnce(out, tag, 'handpose detectHand');
    const open = at + tag.length - 1;
    let depth = 0, j = open;
    for (;;) {
        const ch = out[j];
        if (ch === '"' || ch === "'") {
            const q = ch; j++;
            while (out[j] !== q) { if (out[j] === '\\') j++; j++; }
        } else if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) break; }
        j++;
    }
    const oldBody = out.slice(at, j + 1);
    if (!oldBody.includes('__waitVideoFrames')) throw new Error('detectHand：內容不是預期的修補版');
    if (!oldBody.includes('__loopGen')) throw new Error('detectHand：基底缺 3.4 世代修補，patch-142d 版本不對');

    const interval = 'null!=o.handpose.predictInterval?o.handpose.predictInterval:' +
        'null!=window.__mlPredictInterval?window.__mlPredictInterval:33';
    const newBody =
        'this.detectHand=function(){' +
        'var _v=o.runtime.ioDevices.video.provider.video;o.video=_v;' +
        'o.__handSeq=(o.__handSeq||0)+1;var _seq=o.__handSeq;' +
        'setTimeout((function(){window.__waitVideoFrames(_v,(function(){' +
        'if(!_v||!(_v.videoWidth>0))return void console.warn("[handpose] no camera picture available — model not started");' +
        'window.__hlmP=window.__hlmP||import("./cdn/alt-models/tasks-vision/vision_bundle.mjs").then(function(tv){' +
        'return tv.FilesetResolver.forVisionTasks("cdn/alt-models/tasks-vision/wasm").then(function(fs){' +
        'return tv.HandLandmarker.createFromOptions(fs,{baseOptions:{modelAssetPath:"cdn/alt-models/tasks-vision/hand_landmarker.task",delegate:"CPU"},runningMode:"VIDEO",numHands:1})})});' +
        'window.__hlmP.then(function(lm){' +
        'if(o.__handSeq!==_seq)return;' +
        'o.handpose={video:_v,model:lm,removeAllListeners:function(){}};' +
        'console.log("[handpose] HandLandmarker (CPU) attached");' +
        'var _clock=performance.now();' +
        'var _step=function(){' +
        'if(o.__handSeq!==_seq||!o.handpose||o.handpose.video!==_v)return;' +
        'if(_v.videoWidth>0&&_v.readyState>=2){' +
        '_clock=Math.max(_clock+1,performance.now());' +
        'try{var r=lm.detectForVideo(_v,_clock);' +
        'if(r&&r.landmarks&&r.landmarks[0]){o.landmarks=r.landmarks[0].map(function(p){return[p.x*_v.videoWidth,p.y*_v.videoHeight,p.z*_v.videoWidth]})}' +
        '}catch(_e){console.warn("[handpose] detect failed:",_e&&_e.message)}}' +
        'setTimeout(_step,' + interval + ')};' +
        '_step()' +
        '}).catch(function(_e){console.warn("[handpose] HandLandmarker init failed:",_e&&_e.message)})' +
        '}))}),150)}';

    out = out.slice(0, at) + newBody + out.slice(j + 1);
    console.log(`  替換 handpose detectHand → HandLandmarker CPU（${oldBody.length} → ${newBody.length} 字元）`);
}

// ---- ML2Scratch 載入不相容學習資料的守門（1.5.x 實驗版存的是 512 維，主線 MobileNet alpha 0.25 = 256 維）----
{
    const ML2_INCOMPATIBLE_MSG = '這份學習資料是舊實驗版（1.5.x）儲存的，特徵格式與這個版本不相容，已取消載入。請在這個版本重新訓練後再儲存。';
    const anchor = 'var o=JSON.parse(t.target.result);e.knnClassifier.load(o,';
    const at = indexOfOnce(out, anchor, 'ML2 knnClassifier.load');
    const guard = 'var o=JSON.parse(t.target.result);' +
        'var _ds=o&&o.dataset,_k=_ds&&Object.keys(_ds)[0],_s=_k!=null&&_ds[_k]&&_ds[_k].shape,_F=_s&&_s[1],_X=window.__ml2FeatureDim||256;' +
        'if(typeof _F==="number"&&_F!==_X){alert(' + JSON.stringify(ML2_INCOMPATIBLE_MSG) + ');console.warn("[ml2scratch] incompatible dataset: "+_F+" != "+_X);return}' +
        'e.knnClassifier.load(o,';
    out = out.slice(0, at) + guard + out.slice(at + anchor.length);
    console.log('  ML2Scratch 不相容學習資料守門已插入');
}

// ---- 守門：其他模組必須與主力基底完全一致 ----
{
    const ml2 = 'featureExtractor("MobileNet",(function(){console.log("[featureExtractor] Model Loaded!")';
    if (out.indexOf(ml2) < 0) throw new Error('ML2Scratch featureExtractor 被動到了');
    if (out.split('u.facemesh(').length - 1 !== 1) throw new Error('facemesh 不該被動到');
    if (out.includes('u.handpose(')) throw new Error('ml5 handpose 仍會被建立');
    if (out.split('e.knnClassifier.load(o,').length - 1 !== 1) throw new Error('ML2 load 應恰好一處');
    if (!out.includes('data-ml-toast')) throw new Error('基底缺 toast');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
