'use strict';

// patch-178.js：
//   1. tfjs 的貼圖池有上限：閒置的貼圖超過上限就還給顯示卡（以前只收不放，
//      ML2Scratch 連續學習幾千筆會把顯示卡記憶體吃光）。
//   2. 繪圖環境遺失後：提示一次，ML2Scratch 不再學習、不下載、不辨識。
// Run: node --test test/patch-178.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const { TEXT } = require('../patch-178-text.js');
const LIMIT = 16777216;
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-178-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-178.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});

const count = (needle) => out.split(needle).length - 1;
const between = (head, tail) => {
    const a = out.indexOf(head);
    assert.ok(a >= 0, '找不到 ' + head);
    const b = out.indexOf(tail, a + head.length);
    assert.ok(b > a, '找不到 ' + tail);
    return out.slice(a + head.length, b);
};

// 1.7.8 的 helper：回傳 { win, shown, clock }
const helpers = () => {
    const shown = [];
    const clock = { now: 1000000 };
    const win = { alert: (m) => shown.push(m) };
    new Function('window', 'Date', between('/*__gpu178__*/', '/*__camhint177__*/'))(win, { now: () => clock.now });
    return { win, shown, clock };
};

// bundle 裡有兩份 tfjs，各有一個貼圖池；兩份都要測
const POOLS = [
    { name: '第一份 tfjs', head: 'or=function(){function e(e){this.gpgpu=e,', tail: '}();function nr(e,t)', names: ['nr', 'Ar'] },
    { name: '第二份 tfjs', head: 'pa=function(){function e(e){this.gpgpu=e,', tail: '}();function Ea(e,t)', names: ['Ea', 'ma'] },
];
const texturePool = (spec) => {
    const { win } = helpers();
    const gpu = { made: 0, deleted: [] };
    const make = () => ({ id: ++gpu.made });
    const gpgpu = {
        createPackedMatrixTexture: make, createFloat16PackedMatrixTexture: make, createFloat32MatrixTexture: make,
        createFloat16MatrixTexture: make, createUnsignedBytesMatrixTexture: make,
        deleteMatrixTexture: (t) => gpu.deleted.push(t.id),
    };
    const src = 'return function(){function e(e){this.gpgpu=e,' + between(spec.head, spec.tail) + '}()';
    const Pool = new Function('window', 'Ke', spec.names[0], spec.names[1], src)(
        win, { PACKED_2X2_FLOAT32: 0 }, () => 0, (shape, type, packed) => shape[0] + '_' + shape[1] + '_' + type + '_' + packed);
    const pool = new Pool(gpgpu);
    const pooled = () => Object.values(pool.freeTextures).reduce((n, list) => n + list.length, 0);
    return { pool, gpu, pooled };
};

for (const spec of POOLS) {
    test(`${spec.name}：同樣大小的貼圖照舊重複使用，不刪`, () => {
        const { pool, gpu } = texturePool(spec);
        const a = pool.acquireTexture([112, 112], 1, true);
        pool.releaseTexture(a, [112, 112], 1, true);
        const b = pool.acquireTexture([112, 112], 1, true);
        assert.strictEqual(b, a);
        assert.strictEqual(gpu.made, 1);
        assert.deepStrictEqual(gpu.deleted, []);
    });

    test(`${spec.name}：每次大小都不同（連續學習）時，閒置貼圖不會無限累積`, () => {
        const { pool, gpu, pooled } = texturePool(spec);
        let previous = null; let worst = 0;
        for (let rows = 1; rows <= 6000; rows++) {
            const shape = [rows, 64];
            const next = pool.acquireTexture(shape, 1, true);
            if (previous) pool.releaseTexture(previous.texture, previous.shape, 1, true);
            previous = { texture: next, shape };
            let texels = 0;
            for (const key of Object.keys(pool.freeTextures)) { const p = key.split('_'); texels += p[0] * p[1] * pool.freeTextures[key].length; }
            worst = Math.max(worst, texels);
        }
        assert.ok(worst <= LIMIT, `閒置貼圖最多 ${worst} 格，應不超過 ${LIMIT}`);
        assert.ok(gpu.deleted.length > 5000, `應該有還給顯示卡，實際刪了 ${gpu.deleted.length} 張`);
        assert.strictEqual(new Set(gpu.deleted).size, gpu.deleted.length, '同一張不該刪兩次');
        assert.ok(!gpu.deleted.includes(previous.texture.id), '還在用的貼圖不能刪');
        assert.strictEqual(pool.getNumFreeTextures(), pooled(), '閒置張數要和實際一致');
        assert.strictEqual(pool.getNumUsedTextures(), 1);
    });

    test(`${spec.name}：清過之後還能正常借還`, () => {
        const { pool, gpu } = texturePool(spec);
        const big = pool.acquireTexture([5000, 5000], 1, true);
        pool.releaseTexture(big, [5000, 5000], 1, true);          // 超過上限，整池清掉
        assert.deepStrictEqual(gpu.deleted, [big.id]);
        assert.strictEqual(pool.getNumFreeTextures(), 0);
        const a = pool.acquireTexture([8, 8], 1, true);
        pool.releaseTexture(a, [8, 8], 1, true);
        assert.strictEqual(pool.acquireTexture([8, 8], 1, true), a);
        assert.strictEqual(gpu.deleted.length, 1);
    });
}

test('繪圖環境遺失前：不提示、不擋', () => {
    const { win, shown } = helpers();
    assert.strictEqual(win.__gpuLostHint(), false);
    assert.strictEqual(win.__gpuLostHint(true), false);
    assert.deepStrictEqual(shown, []);
});

test('繪圖環境遺失：當下提示一次；之後每次學習都擋，30 秒內不重複提示', () => {
    const { win, shown, clock } = helpers();
    win.__gpuLost(); win.__gpuLost();
    assert.deepStrictEqual(shown, [TEXT.gpuLost]);
    clock.now += 5000;
    assert.strictEqual(win.__gpuLostHint(), true);
    assert.strictEqual(shown.length, 1);
    clock.now += 30000;
    assert.strictEqual(win.__gpuLostHint(), true);
    assert.strictEqual(shown.length, 2);
    clock.now += 60000;
    assert.strictEqual(win.__gpuLostHint(true), true, '定時辨識也要擋');
    assert.strictEqual(shown.length, 2, '定時辨識不再重複提示');
});

// ML2Scratch 的方法，掛在假的擴充功能上
const ml2 = (key, nextKey, lost) => {
    // ml5 也有同名的方法；從 ML2Scratch 擴充功能的位置開始找
    const from = out.indexOf("{key:\"addExample1\",value:");
    const head = `{key:"${key}",value:`;
    const start = out.indexOf(head, from);
    assert.ok(from >= 0 && start >= 0, "找不到 " + key);
    const src = out.slice(start + head.length, out.indexOf(`},{key:"${nextKey}"`, start));
    const calls = { infer: 0, added: 0, saved: 0, classified: 0, disposed: 0, hint: [] };
    const win = { __gpuLostHint: (quiet) => { calls.hint.push(!!quiet); return lost; }, __mlReadyInput: () => Promise.resolve({ tagName: 'CANVAS' }) };
    const ext = {
        firstTrainingWarning() {}, updateCounts() {}, actionRepeated: () => false,
        featureExtractor: { infer: () => { calls.infer++; return { dispose() { calls.disposed++; } }; } },
        knnClassifier: { addExample: () => { calls.added++; }, save: () => { calls.saved++; }, getNumLabels: () => 1, classify: () => { calls.classified++; } },
        runtime: { ioDevices: { video: { provider: null } } }, input: { tagName: 'CANVAS' },
    };
    const method = new Function('window', 'console', 'return ' + src)(win, { warn() {}, log() {} });
    return { run: (args) => method.call(ext, args), calls };
};

test('繪圖環境遺失後：四個學習積木都不再學習（筆數不再增加）', async () => {
    for (const [key, next] of [['addExample1', 'addExample2'], ['addExample2', 'addExample3'], ['addExample3', 'train'], ['train', 'trainAny']]) {
        const dead = ml2(key, next, true);
        await dead.run({ LABEL: '4' });
        assert.deepStrictEqual([dead.calls.infer, dead.calls.added], [0, 0], key);
        assert.deepStrictEqual(dead.calls.hint, [false], key + ' 應該提示');
        const alive = ml2(key, next, false);
        await alive.run({ LABEL: '4' });
        assert.deepStrictEqual([alive.calls.infer, alive.calls.added], [1, 1], key + ' 正常時照常學習');
        assert.strictEqual(alive.calls.disposed, 1, key + ' 學完要釋放這一筆的特徵');
    }
});

test('繪圖環境遺失後：不下載學習資料（避免存出全是 0 的檔案）', () => {
    const dead = ml2('download', 'upload', true);
    dead.run();
    assert.strictEqual(dead.calls.saved, 0);
    assert.deepStrictEqual(dead.calls.hint, [false]);
    const alive = ml2('download', 'upload', false);
    alive.run();
    assert.strictEqual(alive.calls.saved, 1);
});

test('繪圖環境遺失後：定時辨識停下來，不重複提示', () => {
    const dead = ml2('classify', 'getTopConfidenceLabel', true);
    dead.run();
    assert.deepStrictEqual([dead.calls.infer, dead.calls.classified], [0, 0]);
    assert.deepStrictEqual(dead.calls.hint, [true]);
    const alive = ml2('classify', 'getTopConfidenceLabel', false);
    alive.run();
    assert.deepStrictEqual([alive.calls.infer, alive.calls.classified], [1, 1]);
});

test('兩份 tfjs 的繪圖環境遺失事件都會通報', () => {
    assert.strictEqual(count('t.preventDefault(),delete Je[e],window.__gpuLost&&window.__gpuLost()'), 2);
});

test('守門：前幾版的修正都還在', () => {
    assert.strictEqual(count('/*__gpu178__*/'), 1);
    assert.strictEqual(count('/*__camhint177__*/'), 1);
    assert.strictEqual(count('/*__nullfix176__*/'), 1);
    assert.ok(out.startsWith('/*__autosave169__*/(function pageHelper()'));
});
