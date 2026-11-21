/*
 * patch-169.js — 1.6.9（2026-11-18）= patch-168（1.6.8）+
 *   A. 副檔名大寫的 .SB3 開啟後專案名稱不見（getProjectTitleFromFilename 的 regex 少了 i 旗標）。
 *   C. 自動儲存（頁面端；主程序端在 main.js 與 autosave-store.js）：
 *      window.__autosaveTick(token)：主程序每 3 分鐘呼叫一次。有變更才存、手動存檔中跳過、
 *      作品執行中延後一輪（最多一輪）。作品用 vm.saveProjectSb3() 打包後以 fetch 傳 Blob 到
 *      POST /__autosave/autosave.sb3；ML2Scratch 學習資料張數有變才傳 autosave-ml2.json
 *      （內容與「下載學習資料」積木存的檔完全相同，可以直接用「上傳學習資料」讀回）。
 *      不顯示等待視窗、不跳提示；任何一步失敗都只記 console，不丟例外、不擋操作。
 *      進行中設 window.__autosaving（手動存檔看的是 window.__saving，兩者互不影響）。
 *   頁面不會主動提示或載入自動儲存的檔（2026-11-18 裁定：要用由使用者自己開），這一版沒有新增給使用者看的文字。
 *   （B. 當掉紀錄全在 main.js，bundle 不用改。）
 * token 只當參數傳入，不存到頁面全域。
 *
 * 用法：node patch-169.js <輸出路徑>
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = process.argv[2];
if (!OUT) { console.error('用法：node patch-169.js <輸出路徑>'); process.exit(1); }

const base = path.join(require('os').tmpdir(), 'lib-168-for-169-' + process.pid + '.js');
execSync(`node "${path.join(__dirname, 'patch-168.js')}" "${base}"`, { stdio: 'inherit' });
let out = fs.readFileSync(base, 'utf8');
fs.unlinkSync(base);

const indexOfOnce = function (hay, needle, label) {
    const first = hay.indexOf(needle);
    if (first < 0) throw new Error(label + '：找不到錨點');
    if (hay.indexOf(needle, first + 1) >= 0) throw new Error(label + '：錨點不唯一');
    return first;
};
const replaceOnce = function (needle, repl, label) {
    const at = indexOfOnce(out, needle, label);
    out = out.slice(0, at) + repl + out.slice(at + needle.length);
};

// ---- A. .SB3 專案名稱 ----
replaceOnce('var t=e.match(/^(.*)\\.sb[23]?$/);', 'var t=e.match(/^(.*)\\.sb[23]?$/i);', '專案名稱 regex');
console.log('  .SB3／.Sb3 專案名稱修正');

// ---- C1. 取得 vm、計變更次數、載入新作品時重設基準 ----
replaceOnce('t.props.vm.on("PROJECT_CHANGED",t.handleProjectChanged),',
    't.props.vm.on("PROJECT_CHANGED",t.handleProjectChanged),' +
    'window.__vm=t.props.vm,' +
    't.props.vm.on("PROJECT_CHANGED",(function(){window.__changeSeq=(0|window.__changeSeq)+1})),' +
    't.props.vm.runtime.on("PROJECT_LOADED",(function(){try{window.__autosaveLoaded&&window.__autosaveLoaded()}catch(_e){}})),',
    'vm PROJECT_CHANGED 掛點');

// ---- C2. 目前的專案名稱（寫進 autosave.json）與載入狀態（載入中不存）----
replaceOnce('(function(e,t){var o=e.scratchGui.projectState.loadingState,n=e.session&&e.session.session&&e.session.session.user;return{isLoadingUpload:',
    '(function(e,t){var o=e.scratchGui.projectState.loadingState,n=e.session&&e.session.session&&e.session.session.user;window.__projTitle=e.scratchGui.projectTitle;window.__projState=o;return{isLoadingUpload:',
    '上傳元件 mapState');

// ---- C3. ML2Scratch：取出學習資料，與下載積木共用同一段程式（存出來的檔完全相同）----
{
    // (a) 取 JSON：ml5 KNN 包裝新增 __dataJson()，save（下載學習資料）改呼叫它
    const saveOld = '{key:"save",value:function(){var e=m()(T.a.mark((function e(t){var o,n,A,i=this;return T.a.wrap((function(e){for(;;)switch(e.prev=e.next){case 0:return ' +
        'o=this.knnClassifier.getClassifierDataset(),this.mapStringToIndex.length>0&&Object.keys(o).forEach((function(e){i.mapStringToIndex[e]&&(o[e].label=i.mapStringToIndex[e])})),' +
        'o=Object.keys(o).reduce((function(_a,_k,_j){return _a[_j]=o[_k],_a}),{}),' +
        'n=Object.keys(o).map((function(e){var t=o[e];return t?t.dataSync():null})),' +
        'A="myKNN.json",t&&(A=t.endsWith(".json")?t:"".concat(t,".json")),e.next=7,ot(JSON.stringify({dataset:o,tensors:n}),A,"application/octet-stream");';
    const saveNew = '{key:"__dataJson",value:function(){var i=this,o=this.knnClassifier.getClassifierDataset();' +
        'this.mapStringToIndex.length>0&&Object.keys(o).forEach((function(e){i.mapStringToIndex[e]&&(o[e].label=i.mapStringToIndex[e])}));' +
        'o=Object.keys(o).reduce((function(_a,_k,_j){return _a[_j]=o[_k],_a}),{});' +
        'var n=Object.keys(o).map((function(e){var t=o[e];return t?t.dataSync():null}));' +
        'return JSON.stringify({dataset:o,tensors:n})}},' +
        '{key:"save",value:function(){var e=m()(T.a.mark((function e(t){var o,n,A,i=this;return T.a.wrap((function(e){for(;;)switch(e.prev=e.next){case 0:return ' +
        'A="myKNN.json",t&&(A=t.endsWith(".json")?t:"".concat(t,".json")),e.next=7,ot(this.__dataJson(),A,"application/octet-stream");';
    replaceOnce(saveOld, saveNew, 'ML2 下載學習資料（save）');

    // (b) 擴充實例掛到 window.__ml2Ext
    replaceOnce('this.knnClassifier=c.KNNClassifier(),this.featureExtractor=c.featureExtractor("MobileNet",',
        'window.__ml2Ext=this,this.knnClassifier=c.KNNClassifier(),this.featureExtractor=c.featureExtractor("MobileNet",',
        'ML2 擴充建構式');
    console.log('  ML2Scratch 學習資料取出已抽成共用');
}

// ---- C4. 手動存檔／下載學習資料完成：更新自動儲存的「已存」基準 ----
replaceOnce('window.__saveDone=function(state,name){try{',
    'window.__saveDone=function(state,name){try{window.__autosaveMark&&window.__autosaveMark(state,name)}catch(_e){}try{',
    '__saveDone');

// ---- C5. 頁面端 helper（放在 bundle 最前面）----
/* eslint-disable */
function pageHelper() {
    if (typeof window === 'undefined' || window.__autosaveTick) return;
    var SB3 = 'autosave.sb3', ML2 = 'autosave-ml2.json', URL = '/__autosave/';
    // savedSeq：已存（自動或手動）時的 __changeSeq；mlBase：已存的學習資料張數簽章；
    // mlPosted：這次頁面載入後傳給主程序的學習資料簽章（null＝還沒傳過）
    var A = { savedSeq: 0, mlBase: '', mlPosted: null, sb3Saved: false, deferred: false, busy: false, busyAt: 0, fails: 0, n: 0 };
    window.__changeSeq = 0 | window.__changeSeq;
    window.__autosaving = false;
    var note = function (status, extra) {
        var o = extra || {};
        o.status = status; o.at = Date.now(); o.n = ++A.n;
        window.__autosaveLast = o;
        return status;
    };
    var mlExt = function () { var x = window.__ml2Ext; return x && x.knnClassifier ? x : null; };
    // 各標籤張數的簽章；沒有擴充或一張都沒有＝''
    var mlSig = function () {
        try {
            var x = mlExt(); if (!x) return '';
            var c = x.knnClassifier.getCountByLabel() || {}, total = 0;
            Object.keys(c).forEach(function (k) { total += Number(c[k]) || 0; });
            return total > 0 ? JSON.stringify(c) : '';
        } catch (e) { return ''; }
    };
    var send = function (method, name, query, body, tok) {
        var ctl = null, timer = null, init = { method: method, headers: { 'X-Autosave-Token': tok }, cache: 'no-store' };
        if (body) init.body = body;
        try { ctl = new AbortController(); init.signal = ctl.signal; timer = setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 3e5); } catch (e) {}
        return fetch(URL + name + (query || ''), init).then(function (r) {
            clearTimeout(timer);
            if (!r.ok) { var err = new Error(name + ' HTTP ' + r.status); err.status = r.status; throw err; }
            return r;
        }, function (e) { clearTimeout(timer); throw e; });
    };
    var ready = function () { return !!(window.__vm && /^SHOWING_/.test(String(window.__projState))); };

    // 載入作品（開檔、新作品）＝目前內容與磁碟上的檔一致，從這裡起算變更
    window.__autosaveLoaded = function () { A.savedSeq = 0 | window.__changeSeq; };
    // 手動存檔完成（main.js will-download → __saveDone）：只更新「已存」基準；之後有新變更照常自動儲存
    window.__autosaveMark = function (state, name) {
        if (state !== 'completed') return;
        if (/\.sb3$/i.test(name || '')) A.savedSeq = 0 | window.__changeSeq;
        else if (/\.json$/i.test(name || '')) A.mlBase = mlSig();
    };

    window.__autosaveTick = function (tok) {
        try {
            var vm = window.__vm;
            if (typeof tok !== 'string' || !tok) return Promise.resolve('no-token');
            if (A.busy && Date.now() - A.busyAt < 6e5) return Promise.resolve('busy');
            if (A.fails >= 3) return Promise.resolve(note('disabled'));
            if (window.__saving) return Promise.resolve(note('skip-saving'));
            if (!ready()) return Promise.resolve(note('skip-loading'));
            var seq = 0 | window.__changeSeq, sig = mlSig();
            var mlDirty = sig !== A.mlBase, projDirty = seq !== A.savedSeq;
            if (!projDirty && !mlDirty) return Promise.resolve(note('skip-nochange'));
            // 作品正在執行：延後一輪；已經延後過一次就照存
            if (vm.runtime.threads.length > 0 && !A.deferred) { A.deferred = true; return Promise.resolve(note('deferred')); }
            A.deferred = false;
            // 學習資料變了但這次載入後還沒存過作品（或學習資料被清空）：作品也要存，autosave.json 才對得上
            if (mlDirty && (sig === '' || !A.sb3Saved)) projDirty = true;
            A.busy = true; A.busyAt = Date.now(); window.__autosaving = true;
            var t0 = performance.now(), info = {};
            var p = Promise.resolve();
            if (mlDirty && sig !== '') {
                p = p.then(function () {
                    var json = mlExt().knnClassifier.__dataJson();
                    info.ml2Bytes = json.length;
                    return send('POST', ML2, '', new Blob([json], { type: 'application/json' }), tok);
                }).then(function () { A.mlPosted = sig; A.mlBase = sig; });
            } else if (mlDirty) {
                p = p.then(function () { A.mlBase = ''; A.mlPosted = null; });
            }
            if (projDirty) {
                p = p.then(function () {
                    var t1 = performance.now();
                    return vm.saveProjectSb3().then(function (blob) {
                        info.packMs = Math.round(performance.now() - t1);
                        info.sb3Bytes = blob.size;
                        var q = '?title=' + encodeURIComponent(String(window.__projTitle || '')) + '&ml2=' + (sig !== '' && A.mlPosted === sig ? '1' : '0');
                        return send('POST', SB3, q, blob, tok);
                    });
                }).then(function () { A.savedSeq = seq; A.sb3Saved = true; });
            }
            return p.then(function () {
                A.busy = false; window.__autosaving = false; A.fails = 0;
                info.ms = Math.round(performance.now() - t0);
                return note('saved', info);
            }, function (e) {
                A.busy = false; window.__autosaving = false;
                // 503＝主程序沒有可寫的資料夾：這次頁面載入不再試。其餘連續失敗 3 次也停（不要每 3 分鐘白白打包一次）
                A.fails = e && e.status === 503 ? 3 : A.fails + 1;
                try { console.warn('[autosave] skipped:', e && e.message); } catch (_e) {}
                return note('error', { error: String(e && e.message) });
            });
        } catch (e) {
            A.busy = false; window.__autosaving = false;
            try { console.warn('[autosave] skipped:', e && e.message); } catch (_e) {}
            return Promise.resolve('error');
        }
    };

}
/* eslint-enable */
{
    const helper = '/*__autosave169__*/(' + pageHelper.toString() + ')();/*__/autosave169__*/\n';
    out = helper + out;
    console.log('  自動儲存 helper 已加在 bundle 最前面');
}

// ---- 守門 ----
{
    const count = (needle) => out.split(needle).length - 1;
    if (count('.sb[23]?$/i)') !== 1 || count('.sb[23]?$/)') !== 0) throw new Error('專案名稱 regex 應恰好一處且帶 i');
    if (count('window.__vm=t.props.vm,') !== 1) throw new Error('window.__vm 掛點應恰好一處');
    if (count('window.__changeSeq=(0|window.__changeSeq)+1') !== 1) throw new Error('__changeSeq 計數應恰好一處');
    if (count('window.__projState=o;') !== 1) throw new Error('window.__projState 掛點應恰好一處');
    if (count('{key:"__dataJson",value:function(){') !== 1 || count('ot(this.__dataJson(),A,"application/octet-stream")') !== 1) throw new Error('ML2 取 JSON 共用不完整');
    if (count('JSON.stringify({dataset:o,tensors:n})') !== 1) throw new Error('ML2 序列化應只剩 __dataJson 一處');
    if (count('e.knnClassifier.clearAllLabels()') !== 2 || count('_a[_j]=o[_k]') !== 1) throw new Error('缺 1.6.7 學習資料存讀修正');
    if (count('window.__ml2Ext=this,') !== 1) throw new Error('window.__ml2Ext 應恰好一處');
    if (count('window.__autosaveMark&&window.__autosaveMark(state,name)') !== 1) throw new Error('__saveDone 掛點應恰好一處');
    if (count('/*__autosave169__*/') !== 1 || !out.startsWith('/*__autosave169__*/(function pageHelper()')) throw new Error('helper 應在最前面且恰好一處');
    // 不得有任何會主動提示或載入自動儲存檔的程式與文字
    for (const k of ['__offerRecovery', '__loadProjectBuffer', '__ml2LoadObj', '__recoveryLast', '__recCb', '要復原嗎', '復原作品', '已復原自動儲存', '無法復原', '連續發生錯誤', '/__autosave/discard']) {
        if (count(k) !== 0) throw new Error('不該出現：' + k);
    }
    const helperEnd = out.indexOf('/*__/autosave169__*/');
    if (/alert\(|__askConfirm|method: 'GET'|"GET"/.test(out.slice(0, helperEnd))) throw new Error('helper 不得跳提示或讀回自動儲存檔');
    // 1.6.8 的東西都還在
    if (count('new Worker("hand-worker.js")') !== 1) throw new Error('缺 1.6.7 handpose worker');
    if (count('window.__saveWait?window.__saveWait():null') !== 1) throw new Error('缺 1.6.7 存檔等待視窗');
    if (count('_end();try{e.props.onSaveFinished&&e.props.onSaveFinished()}catch(_x){') !== 1) throw new Error('缺 1.6.8 存檔完成先關遮罩');
    if (!out.includes('window.__askConfirm=function(o)')) throw new Error('缺 1.6.5 確認視窗');
}

fs.writeFileSync(OUT, out);
console.log('完成：' + OUT + '（' + out.length + ' 字元）');
