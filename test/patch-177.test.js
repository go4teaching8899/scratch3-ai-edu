'use strict';

// patch-177.js：
//   1. 要不到攝影機時跳提示，下次「開啟攝影機」會重新要（以前失敗一次就要重開程式）。
//   2. 載入的作品有用到 ML2Scratch 時提示「目前沒有學習資料」。
//   3. 兩則提示同時出現時上下排開，不重疊。
// Run: node --test test/patch-177.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const { TEXT } = require('../patch-177-text.js');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-177-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-177.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});

const between = (head, tail) => {
    const a = out.indexOf(head);
    assert.ok(a >= 0, '找不到 ' + head);
    const b = out.indexOf(tail, a + head.length);
    assert.ok(b > a, '找不到 ' + tail);
    return out.slice(a + head.length, b);
};

// 攝影機提示的 helper：回傳 { hint, shown, clock }
const cameraHint = () => {
    const shown = [];
    const clock = { now: 1000000 };
    const win = { alert: (m) => shown.push(m) };
    new Function('window', 'Date', between('/*__camhint177__*/', '/*__camBootstrap__*/'))(win, { now: () => clock.now });
    return { hint: win.__camFailHint, shown, clock };
};

test('攝影機提示：找不到裝置與其他失敗各有措辭', () => {
    const a = cameraHint();
    a.hint({ name: 'NotFoundError' });
    assert.deepStrictEqual(a.shown, [TEXT.camNotFound]);
    const b = cameraHint();
    b.hint({ name: 'NotReadableError' });
    assert.deepStrictEqual(b.shown, [TEXT.camBusy]);
    const c = cameraHint();
    c.hint(undefined);
    assert.deepStrictEqual(c.shown, [TEXT.camBusy]);
});

test('攝影機提示：30 秒內連續失敗只提示一次，超過才再提示', () => {
    const { hint, shown, clock } = cameraHint();
    hint({ name: 'NotReadableError' });
    clock.now += 29000; hint({ name: 'NotReadableError' });
    assert.strictEqual(shown.length, 1);
    clock.now += 2000; hint({ name: 'NotReadableError' });
    assert.strictEqual(shown.length, 2);
});

// scratch-gui 的 _setupVideo，連同它用的請求佇列（Dh）
const videoProvider = (getUserMedia) => {
    const src = '{key:"_setupVideo",value:' + between('{key:"_setupVideo",value:', '},{key:"videoReady"') + '}';
    const stack = [];
    const hints = [];
    const doc = { createElement: () => ({ play() {} }) };
    const win = { __camFailHint: (e) => hints.push(e && e.name), URL: { createObjectURL: () => '' } };
    const entry = new Function('Dh', 'vu', 'document', 'window', 'return ' + src)(stack, () => getUserMedia, doc, win);
    const provider = { errors: [], onError(e) { this.errors.push(e); }, _setupVideo: entry.value };
    return { provider, stack, hints };
};
const stream = () => ({ getTracks: () => [{ id: 'track' }] });

test('要不到攝影機：跳提示，而且下一次會重新要攝影機', async () => {
    let calls = 0;
    const busy = Object.assign(new Error('busy'), { name: 'NotReadableError' });
    const { provider, stack, hints } = videoProvider(() => (++calls === 1 ? Promise.reject(busy) : Promise.resolve(stream())));
    await provider._setupVideo();
    assert.strictEqual(calls, 1);
    assert.deepStrictEqual(hints, ['NotReadableError']);
    assert.strictEqual(provider._singleSetup, null);
    assert.strictEqual(stack.length, 0, '失敗的請求不該留在佇列裡');
    assert.strictEqual(provider.errors.length, 1);

    await provider._setupVideo();
    assert.strictEqual(calls, 2, '第二次應該重新要攝影機');
    assert.ok(provider._video && provider._track, '第二次成功後應有畫面來源');
    assert.strictEqual(hints.length, 1, '成功不提示');
});

test('攝影機正常：不提示，同一次設定只要一次攝影機', async () => {
    let calls = 0;
    const { provider, stack, hints } = videoProvider(() => { calls++; return Promise.resolve(stream()); });
    await Promise.all([provider._setupVideo(), provider._setupVideo()]);
    assert.strictEqual(calls, 1);
    assert.strictEqual(stack.length, 1);
    assert.deepStrictEqual(hints, []);
});

test('攝影機開了但一直沒有畫面：也跳提示', () => {
    assert.ok(out.includes('giving up");window.__camFailHint&&window.__camFailHint({name:"NoFrames"});return remember(stream)'));
});

// ML2Scratch 換作品時的重設（含提示）
const ml2Reset = (targets) => {
    const src = between('{key:"__resetForProject",value:', '},{key:"getLabel"');
    const shown = [];
    const win = { alert: (m) => shown.push(m) };
    const ext = {
        knnClassifier: { clearAllLabels() {} }, when_received_arr: [],
        runtime: { targets, ioDevices: { video: { provider: null } } },
    };
    new Function('window', 'setInterval', 'clearInterval', 'return ' + src)(win, () => 1, () => {}).call(ext);
    return { shown, ext };
};
const target = (opcodes) => ({ blocks: { _blocks: Object.fromEntries(opcodes.map((o, i) => ['b' + i, { opcode: o }])) } });

test('載入的作品有 ML2Scratch 積木：提示一次沒有學習資料', () => {
    const { shown, ext } = ml2Reset([target(['event_whenflagclicked']), target(['motion_movesteps', 'ml2scratch_getLabel'])]);
    assert.deepStrictEqual(shown, [TEXT.ml2NoData]);
    assert.strictEqual(ext.counts, null);
});

test('載入的作品沒有 ML2Scratch 積木：不提示', () => {
    assert.deepStrictEqual(ml2Reset([target(['event_whenflagclicked', 'handpose2scratch_getX'])]).shown, []);
    assert.deepStrictEqual(ml2Reset([]).shown, []);
});

test('角色資料形狀不對時不出錯、不提示', () => {
    for (const targets of [undefined, [null, {}, { blocks: {} }, { blocks: { _blocks: { a: null, b: {} } } }]]) {
        assert.deepStrictEqual(ml2Reset(targets).shown, []);
    }
});

// 提示條：回傳依序畫出來的提示（每個帶 style.top）
const toasts = () => {
    const live = [];
    const doc = {
        body: { appendChild: (d) => live.push(d) },
        createElement: () => {
            const d = { style: {}, setAttribute() {}, remove() { live.splice(live.indexOf(d), 1); } };
            d.getBoundingClientRect = () => { const top = parseFloat(d.style.top); return { top, bottom: top + 44 }; };
            return d;
        },
        querySelectorAll: () => live.slice(),
    };
    const win = {};
    const src = ';(function(){try{window.alert=function(m){' + between(';(function(){try{window.alert=function(m){', '/*__camhint177__*/');
    new Function('window', 'document', 'setTimeout', 'console', src)(win, doc, () => 0, { log() {} });
    return { alert: win.alert, live };
};

test('提示條：第一則在最上面，第二則排在第一則下方不重疊', () => {
    const { alert, live } = toasts();
    alert('甲'); alert('乙');
    assert.strictEqual(live[0].style.top, '16px');
    assert.strictEqual(live[1].style.top, '68px');
    live[0].remove(); live[0].remove();
    alert('丙');
    assert.strictEqual(live[0].style.top, '16px');
});

test('守門：前幾版的修正都還在', () => {
    assert.strictEqual(out.split('/*__nullfix176__*/').length - 1, 1);
    assert.strictEqual(out.split('/*__camhint177__*/').length - 1, 1);
    assert.strictEqual(out.split('.catch((function(e){o._singleSetup=null,o.onError(e)}))').length - 1, 0);
    assert.ok(out.startsWith('/*__autosave169__*/(function pageHelper()'));
});
