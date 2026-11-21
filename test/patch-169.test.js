'use strict';

// patch-169.js（1.6.9）：.SB3 專案名稱、自動儲存的頁面端（沒有復原詢問，沒有新增給使用者看的文字）。
// Run: node --test test/patch-169.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-169-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-169.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});

const count = (needle) => out.split(needle).length - 1;
// 2026-11-18 裁定拿掉的東西：bundle 裡一個都不能有
const REMOVED = ['__offerRecovery', '__loadProjectBuffer', '__ml2LoadObj', '__recoveryLast', '__recCb',
    '要復原嗎', '復原作品', '已復原自動儲存', '無法復原', '連續發生錯誤', '/__autosave/discard'];

test('每個掛點恰好一處，1.6.8 的修正都還在', () => {
    assert.strictEqual(count('window.__vm=t.props.vm,'), 1);
    assert.strictEqual(count('window.__changeSeq=(0|window.__changeSeq)+1'), 1);
    assert.strictEqual(count('window.__projTitle=e.scratchGui.projectTitle;window.__projState=o;'), 1);
    assert.strictEqual(count('{key:"__dataJson",value:function(){'), 1);
    assert.strictEqual(count('window.__ml2Ext=this,'), 1);
    assert.strictEqual(count('window.__autosaveMark&&window.__autosaveMark(state,name)'), 1);
    assert.strictEqual(count('/*__autosave169__*/'), 1);
    assert.ok(out.startsWith('/*__autosave169__*/(function pageHelper()'));
    // 1.6.5～1.6.8
    assert.strictEqual(count('new Worker("hand-worker.js")'), 1);
    assert.strictEqual(count('window.__saveWait?window.__saveWait():null'), 1);
    assert.strictEqual(count('e.knnClassifier.clearAllLabels()'), 2);
    assert.strictEqual(count('window.__camSkip(this,'), 3);
    assert.ok(out.includes('window.__askConfirm=function(o)'));
    assert.ok(out.includes('__skR.destroySkin(id)'));
});

test('沒有復原詢問、沒有新增給使用者看的文字', () => {
    for (const k of REMOVED) assert.strictEqual(count(k), 0, k);
    const helper = out.slice(0, out.indexOf('/*__/autosave169__*/'));
    assert.ok(!/alert\(|confirm\(|__askConfirm/.test(helper), 'helper 不跳任何提示或對話框');
    assert.ok(!/[\u4e00-\u9fff]{2,}[。？！]['"]/.test(helper.replace(/\/\/[^\n]*/g, '')), 'helper 沒有中文字串（註解不算）');
    assert.ok(!/'GET'|"GET"|\.arrayBuffer\(|loadProject/.test(helper), 'helper 不讀回、不載入自動儲存的檔');
    // 1.6.8 的上傳讀檔與 onload 沒被動到（上傳學習資料、開啟作品走原本的路）
    assert.strictEqual(count('.catch((function(t){j.a.warn(t),alert(e.props.intl.formatMessage(ie.loadError))})).then((function(){e.props.onLoadingFinished(e.props.loadingState,o),e.removeFileObjects()}))'), 1);
    assert.strictEqual(count('},o.onloadend=function(e){document.getElementById("upload-files").value=""}'), 1);
});

test('A：副檔名大小寫都取得到專案名稱', () => {
    const a = out.indexOf('{key:"getProjectTitleFromFilename",value:');
    const b = out.indexOf('},{key:"onload"', a);
    const fn = new Function('return ' + out.slice(a + '{key:"getProjectTitleFromFilename",value:'.length, b))();
    assert.strictEqual(fn('示範作品A.SB3'), '示範作品A');
    assert.strictEqual(fn('a.Sb3'), 'a');
    assert.strictEqual(fn('a.sb3'), 'a');
    assert.strictEqual(fn('old.SB2'), 'old');
    assert.strictEqual(fn('older.sb'), 'older');
    assert.strictEqual(fn('My.Project.v2.sB3'), 'My.Project.v2');
    assert.strictEqual(fn('x'.repeat(150) + '.SB3').length, 100);
    assert.strictEqual(fn('readme.txt'), '');
    assert.strictEqual(fn(''), '');
});

// ---- 頁面端 helper：用假的 window／vm／fetch 實際跑 ----
function makePage(opts) {
    opts = opts || {};
    const a = out.indexOf('/*__autosave169__*/') + '/*__autosave169__*/'.length;
    const b = out.indexOf('/*__/autosave169__*/');
    const calls = [];           // fetch 呼叫
    const alerts = [];
    const asks = [];
    const warns = [];
    const page = {
        threads: [], counts: null, saveCalls: 0,
        status: {},             // 'POST autosave.sb3' → HTTP 狀態（預設 200）
    };
    const win = { __changeSeq: 0 };
    win.__vm = {
        runtime: { threads: page.threads },
        saveProjectSb3() { page.saveCalls++; if (opts.saveThrows) throw new Error('pack failed'); return Promise.resolve({ size: 1234, kind: 'sb3-blob' }); },
    };
    const ext = {
        knnClassifier: { getCountByLabel: () => page.counts || {}, __dataJson: () => '{"dataset":{},"tensors":[]}' },
    };
    if (opts.withExt) win.__ml2Ext = ext;
    win.__projState = opts.notReady ? 'LOADING_VM_FILE_UPLOAD' : 'SHOWING_WITHOUT_ID';
    win.__projTitle = '我的作品';
    win.__askConfirm = (o) => { asks.push(o); return Promise.resolve(page.answer); };
    const ctx = {
        window: win, document: { querySelectorAll: () => [] }, console: { warn: (...x) => warns.push(x.join(' ')), log() {} },
        performance: { now: () => Date.now() }, Promise, JSON, Object, Number, String, Date, Math, Error, isNaN, encodeURIComponent,
        setTimeout, clearTimeout, AbortController,
        Blob: function (parts, o) { this.parts = parts; this.type = o && o.type; this.size = String(parts[0]).length; },
        alert: (m) => alerts.push(m),
        fetch: (url, init) => {
            calls.push({ url, method: init.method, token: init.headers['X-Autosave-Token'], body: init.body });
            if (opts.fetchRejects) return Promise.reject(new Error('network down'));
            const name = url.split('?')[0].split('/').pop();
            const st = page.status[init.method + ' ' + name] || 200;
            return Promise.resolve({ ok: st === 200, status: st });
        },
    };
    vm.createContext(ctx);
    vm.runInContext(out.slice(a, b), ctx);
    return { win, page, calls, alerts, asks, warns, ext };
}
const TOK = 'tok-' + 'x'.repeat(40);

test('C：helper 語法正確、token 不留在頁面全域', async () => {
    const p = makePage();
    assert.strictEqual(typeof p.win.__autosaveTick, 'function');
    assert.strictEqual(p.win.__offerRecovery, undefined);
    assert.strictEqual(p.win.__loadProjectBuffer, undefined);
    p.win.__changeSeq = 1;
    await p.win.__autosaveTick(TOK);
    const dump = JSON.stringify(Object.keys(p.win).map(k => { try { return JSON.stringify(p.win[k]); } catch (e) { return ''; } }));
    assert.ok(!dump.includes(TOK), 'window 上找不到 token');
    assert.strictEqual(await p.win.__autosaveTick(), 'no-token');
    assert.strictEqual(await p.win.__autosaveTick(''), 'no-token');
});

test('C：沒有變更就跳過；有變更才打包並 POST（Blob 原樣傳、帶 token 與標題）', async () => {
    const p = makePage();
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'skip-nochange');
    assert.strictEqual(p.page.saveCalls, 0);
    assert.strictEqual(p.calls.length, 0);

    p.win.__changeSeq = 3;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved');
    assert.strictEqual(p.page.saveCalls, 1);
    assert.strictEqual(p.calls.length, 1);
    assert.strictEqual(p.calls[0].method, 'POST');
    assert.strictEqual(p.calls[0].url, '/__autosave/autosave.sb3?title=' + encodeURIComponent('我的作品') + '&ml2=0');
    assert.strictEqual(p.calls[0].token, TOK);
    assert.deepStrictEqual(p.calls[0].body, { size: 1234, kind: 'sb3-blob' }, 'saveProjectSb3 的 Blob 直接當 body（不轉 base64）');
    assert.strictEqual(p.win.__autosaving, false);
    assert.strictEqual(p.win.__autosaveLast.status, 'saved');
    assert.strictEqual(p.win.__autosaveLast.sb3Bytes, 1234);

    assert.strictEqual(await p.win.__autosaveTick(TOK), 'skip-nochange', '存過之後沒再改就不重存');
    assert.strictEqual(p.page.saveCalls, 1);
});

test('C：手動存檔中跳過；自動儲存進行中 __autosaving 為真、__saving 不被動到', async () => {
    const p = makePage();
    p.win.__changeSeq = 1;
    p.win.__saving = true;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'skip-saving');
    assert.strictEqual(p.page.saveCalls, 0);
    p.win.__saving = false;
    const pending = p.win.__autosaveTick(TOK);
    assert.strictEqual(p.win.__autosaving, true);
    assert.strictEqual(p.win.__saving, false, '自動儲存不佔用手動存檔的旗標');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'busy', '上一輪還沒完不重入');
    assert.strictEqual(await pending, 'saved');
    assert.strictEqual(p.win.__autosaving, false);
});

test('C：作品執行中延後一輪，下一輪照存', async () => {
    const p = makePage();
    p.win.__changeSeq = 1;
    p.page.threads.push({});
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'deferred');
    assert.strictEqual(p.page.saveCalls, 0);
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved', '連續延後一次後就照存');
    p.win.__changeSeq = 2;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'deferred', '存完後又有變更：重新算一輪');
    p.page.threads.length = 0;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved');
});

test('C：編輯器還在載入（開檔中、新作品載入中）時跳過；載完就存', async () => {
    const a = makePage({ notReady: true });
    a.win.__changeSeq = 1;
    assert.strictEqual(await a.win.__autosaveTick(TOK), 'skip-loading');
    assert.strictEqual(a.page.saveCalls, 0);
    a.win.__projState = 'SHOWING_WITH_ID';
    assert.strictEqual(await a.win.__autosaveTick(TOK), 'saved');
    const b = makePage();
    b.win.__changeSeq = 1;
    b.win.__projState = undefined;
    assert.strictEqual(await b.win.__autosaveTick(TOK), 'skip-loading', '狀態還沒掛上也不存');
});

test('C：學習資料張數有變才傳；先傳學習資料再傳作品（ml2=1）；清空後作品改帶 ml2=0', async () => {
    const p = makePage({ withExt: true });
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'skip-nochange', '有擴充但一張都沒有');
    p.page.counts = { 1: 3, 2: 2 };
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved');
    assert.deepStrictEqual(p.calls.map(c => c.url), ['/__autosave/autosave-ml2.json', '/__autosave/autosave.sb3?title=' + encodeURIComponent('我的作品') + '&ml2=1']);
    assert.strictEqual(p.calls[0].body.parts[0], '{"dataset":{},"tensors":[]}');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'skip-nochange');

    p.calls.length = 0;
    p.page.counts = { 1: 4, 2: 2 };
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved');
    assert.deepStrictEqual(p.calls.map(c => c.url), ['/__autosave/autosave-ml2.json'], '只有學習資料變：不重新打包作品');

    p.calls.length = 0;
    p.win.__changeSeq = 5;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved');
    assert.deepStrictEqual(p.calls.map(c => c.url.split('&')[1]), ['ml2=1'], '只有作品變：帶 ml2=1、不重傳學習資料');

    p.calls.length = 0;
    p.page.counts = { 1: 0, 2: 0 };
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved');
    assert.deepStrictEqual(p.calls.map(c => c.url.split('&')[1]), ['ml2=0'], '學習資料清空：作品重存並標 ml2=0');
});

test('C：手動存檔／下載學習資料完成只更新基準；之後有新變更照常自動儲存', async () => {
    const p = makePage({ withExt: true });
    p.win.__changeSeq = 2;
    p.win.__autosaveMark('interrupted', 'a.sb3');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved', '沒存成功不算');
    p.win.__changeSeq = 3;
    p.win.__autosaveMark('completed', '我的作品.SB3');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'skip-nochange');
    p.page.counts = { 1: 2 };
    p.win.__autosaveMark('completed', 'myKNN.json');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'skip-nochange');
    assert.strictEqual(p.calls.length, 1, '沒有刪除或其他請求');
    p.win.__changeSeq = 4;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved', '手動存檔之後再改：照常自動儲存');
    assert.ok(p.calls.every(c => c.method === 'POST'), '頁面只會 POST');
});

test('C：載入新作品後從那裡起算變更', async () => {
    const p = makePage();
    p.win.__changeSeq = 7;
    p.win.__autosaveLoaded();
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'skip-nochange');
    p.win.__changeSeq = 8;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved');
});

test('C：任何失敗都安靜放棄（不丟例外、不跳提示），連續 3 次後停用', async () => {
    for (const opts of [{ fetchRejects: true }, { saveThrows: true }]) {
        const p = makePage(opts);
        p.win.__changeSeq = 1;
        for (let i = 0; i < 3; i++) {
            assert.strictEqual(await p.win.__autosaveTick(TOK), 'error');
            assert.strictEqual(p.win.__autosaving, false);
        }
        assert.strictEqual(p.alerts.length, 0);
        assert.strictEqual(await p.win.__autosaveTick(TOK), 'disabled');
        assert.strictEqual(p.page.saveCalls, opts.saveThrows ? 3 : 3, '停用後不再打包');
    }
    // HTTP 失敗：基準不動，下一輪會再試；成功後失敗次數歸零
    const p = makePage();
    p.win.__changeSeq = 1;
    p.page.status['POST autosave.sb3'] = 500;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'error');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'error');
    p.page.status['POST autosave.sb3'] = 200;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'saved');
    p.win.__changeSeq = 2;
    p.page.status['POST autosave.sb3'] = 500;
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'error');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'error');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'error');
    assert.strictEqual(await p.win.__autosaveTick(TOK), 'disabled');
    // 主程序沒有可寫的資料夾（503）：第一次就停用
    const q = makePage();
    q.win.__changeSeq = 1;
    q.page.status['POST autosave.sb3'] = 503;
    assert.strictEqual(await q.win.__autosaveTick(TOK), 'error');
    assert.strictEqual(await q.win.__autosaveTick(TOK), 'disabled');
    assert.strictEqual(q.page.saveCalls, 1);
    // vm 壞掉也不丟例外
    const r = makePage();
    r.win.__changeSeq = 1;
    r.win.__vm = null;
    assert.strictEqual(await r.win.__autosaveTick(TOK), 'skip-loading');
});

// ---- ML2：自動儲存與下載積木共用同一段取出 ----
test('ML2 __dataJson：與原本下載學習資料的內容相同（類別編號重排、標籤帶入）', () => {
    const a = out.indexOf('{key:"__dataJson",value:') + '{key:"__dataJson",value:'.length;
    const b = out.indexOf('},{key:"save",value:function(){var e=m()(', a);
    const fn = new Function('return ' + out.slice(a, b))();
    const t = (label, data) => ({ shape: [data.length / 2, 2], dtype: 'float32', label, dataSync: () => Float32Array.from(data) });
    const self = { knnClassifier: { getClassifierDataset: () => ({ 1: t(null, [1, 2]), 3: t(null, [3, 4, 5, 6]) }) }, mapStringToIndex: ['x', 'A', 'y', 'B'] };
    const o = JSON.parse(fn.call(self));
    assert.deepStrictEqual(Object.keys(o.dataset), ['0', '1']);
    assert.deepStrictEqual(o.dataset['0'].shape, [1, 2]);
    assert.strictEqual(o.dataset['0'].label, 'A');
    assert.strictEqual(o.dataset['1'].label, 'B');
    assert.deepStrictEqual(o.tensors, [{ 0: 1, 1: 2 }, { 0: 3, 1: 4, 2: 5, 3: 6 }]);
    assert.strictEqual(count('ot(this.__dataJson(),A,"application/octet-stream")'), 1, '下載學習資料積木改用同一段');
});

test('ML2 上傳學習資料（1.6.7／1.6.8 的檢查）原封不動', () => {
    const a = out.indexOf('{key:"uploadButtonClicked",value:function(){');
    const b = out.indexOf('{key:"classify"', a);
    const src = out.slice(a, b);
    assert.ok(src.includes('try{o=JSON.parse(t.target.result)}catch(_e){'));
    assert.ok(src.includes('e.knnClassifier.clearAllLabels()'), '先清空再載入');
    assert.strictEqual(src.split('e.knnClassifier.load(').length - 1, 1, '載入邏輯仍在上傳積木裡');
    assert.doesNotThrow(() => new Function('return [' + src.replace(/,$/, '') + ']'));
});
