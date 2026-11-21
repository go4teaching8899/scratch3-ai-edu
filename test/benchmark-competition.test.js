'use strict';

// Tests for the competition-compliance layer of the F2 check.
// Run: node --test stretch3-electron/test/benchmark-competition.test.js
//
// Score and compliance are two different dimensions: a modern i3/8GB box can
// legitimately score 97 (the index is iGPU-bound), yet still violate the
// announced hardware spec. This layer checks the spec item by item, with a
// tri-state ok (true / false / null = needs human review).

const test = require('node:test');
const assert = require('node:assert');

const { competitionCheck, cpuTierOf } = require('../app/benchmark-competition.js');
const { classifyGpu } = require('../app/benchmark-device.js');
const { gradeMachine } = require('../app/benchmark-score.js');

const SMOOTH = {
    backend: 'webgl',
    mobilenetMs: 20, facemeshMs: 30, handposeMs: 40,
    stageFps: 60, inputLagMs: 20, coldLoadMs: 3000,
    cpuSingleMs: 150,
};

const COMPLIANT_ENV = {
    totalMemGb: 16,
    gpuClass: 'integrated',
    renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11)',
    cpuModel: '13th Gen Intel(R) Core(TM) i5-13500',
};

const itemFor = (result, needle) =>
    result.items.find(item => item.label.includes(needle));

// ---- cpuTierOf: parse the measured model string, never trust self-reports ----

test('cpuTierOf recognises Intel Core, Core Ultra and AMD Ryzen tiers', () => {
    assert.strictEqual(cpuTierOf('13th Gen Intel(R) Core(TM) i5-13500'), 5);
    assert.strictEqual(cpuTierOf('11th Gen Intel(R) Core(TM) i7-11700 @ 2.50GHz'), 7);
    assert.strictEqual(cpuTierOf('12th Gen Intel(R) Core(TM) i3-12100'), 3);
    assert.strictEqual(cpuTierOf('Intel(R) Core(TM) i9-14900K'), 9);
    assert.strictEqual(cpuTierOf('Intel(R) Core(TM) Ultra 5 235'), 5);
    assert.strictEqual(cpuTierOf('Intel(R) Core(TM) Ultra 7 155H'), 7);
    assert.strictEqual(cpuTierOf('AMD Ryzen 7 260 w/ Radeon 780M Graphics'), 7);
    assert.strictEqual(cpuTierOf('AMD Ryzen AI 9 HX 370'), 9);
    assert.strictEqual(cpuTierOf('Snapdragon X Elite'), null);
    assert.strictEqual(cpuTierOf(''), null);
    assert.strictEqual(cpuTierOf(null), null);
});

// ---- classifyGpu: which chip actually renders, from the WebGL string ----

test('classifyGpu spots discrete NVIDIA/AMD/Intel Arc cards', () => {
    assert.strictEqual(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Ti)'), 'discrete');
    assert.strictEqual(classifyGpu('NVIDIA Quadro P1000'), 'discrete');
    assert.strictEqual(classifyGpu('ANGLE (AMD, AMD Radeon RX 7600)'), 'discrete');
    assert.strictEqual(classifyGpu('Intel(R) Arc(TM) A750 Graphics'), 'discrete');
    assert.strictEqual(classifyGpu('Intel(R) Arc(TM) B580 Graphics'), 'discrete');
    assert.strictEqual(classifyGpu('Intel(R) Arc(TM) B570 Graphics'), 'discrete');
    // 筆電獨顯型號帶 M
    assert.strictEqual(classifyGpu('Intel(R) Arc(TM) A370M Graphics'), 'discrete');
    assert.strictEqual(classifyGpu('ANGLE (Intel, Intel(R) Arc(TM) A770M Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'discrete');
});

test('classifyGpu：Panther Lake 內顯 Arc B370／B390（B3xx、不帶 M）算內顯（2026-11-19 現場誤判回報）', () => {
    assert.strictEqual(classifyGpu('Intel(R) Arc(TM) B390 GPU'), 'integrated');
    assert.strictEqual(classifyGpu('Intel(R) Arc(TM) B370 GPU'), 'integrated');
    assert.strictEqual(classifyGpu('ANGLE (Intel, Intel(R) Arc(TM) B390 GPU (0x0000B0A0) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'integrated');
});

test('classifyGpu recognises software rasterizers before anything else', () => {
    assert.strictEqual(classifyGpu('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))'), 'software');
    assert.strictEqual(classifyGpu('Google SwiftShader'), 'software');
    assert.strictEqual(classifyGpu('Microsoft Basic Render Driver'), 'software');
});

test('classifyGpu keeps integrated chips integrated, including Ultra-era Arc', () => {
    assert.strictEqual(classifyGpu('ANGLE (Intel, Intel(R) UHD Graphics 770)'), 'integrated');
    assert.strictEqual(classifyGpu('Intel(R) Iris(R) Xe Graphics'), 'integrated');
    assert.strictEqual(classifyGpu('Intel(R) Arc(TM) Graphics'), 'integrated');
    assert.strictEqual(classifyGpu('AMD Radeon(TM) Graphics'), 'integrated');
    assert.strictEqual(classifyGpu('AMD Radeon 780M Graphics'), 'integrated');
    assert.strictEqual(classifyGpu(null), 'unknown');
});

// ---- competitionCheck: five items, all must pass ----

test('a compliant iGPU i5/16GB machine passes every item', () => {
    const result = competitionCheck(gradeMachine(SMOOTH), COMPLIANT_ENV);
    assert.strictEqual(result.verdict, '符合', JSON.stringify(result.items));
    assert.ok(result.items.every(item => item.ok === true));
    assert.strictEqual(result.items.length, 4);
});

// The runtime block neutralises discrete GPUs (dual-GPU boxes run on the iGPU,
// discrete-only boxes run on the CPU), so the GPU itself is NOT a compliance
// item — a blocked machine simply fails item 1 with its real, slow score.
test('GPU state never appears in the items and never affects the verdict', () => {
    const gpuStates = [
        { gpuClass: 'discrete', renderer: 'NVIDIA GeForce RTX 5060 Ti' },
        { gpuClass: 'software', renderer: 'Google SwiftShader', gpuBlocked: true },
        { gpuClass: 'software', renderer: 'Google SwiftShader' },
        { gpuClass: 'unknown', renderer: null },
    ];
    for (const state of gpuStates) {
        const result = competitionCheck(gradeMachine(SMOOTH), { ...COMPLIANT_ENV, ...state });
        assert.strictEqual(result.verdict, '符合', JSON.stringify(state));
        assert.strictEqual(result.items.length, 4);
        assert.ok(!result.items.some(item => item.label.includes('顯')), JSON.stringify(state));
    }
});

test('an i3 fails as below range, an i9 as above range', () => {
    const low = competitionCheck(gradeMachine(SMOOTH),
        { ...COMPLIANT_ENV, cpuModel: 'Intel(R) Core(TM) i3-14100' });
    assert.strictEqual(low.verdict, '不符合');
    assert.ok(itemFor(low, 'CPU 等級').note.includes('低於'));

    const high = competitionCheck(gradeMachine(SMOOTH),
        { ...COMPLIANT_ENV, cpuModel: 'Intel(R) Core(TM) i9-14900' });
    assert.strictEqual(high.verdict, '不符合');
    assert.ok(itemFor(high, 'CPU 等級').note.includes('高於'));
});

test('AMD Ryzen 7 counts as in range', () => {
    const result = competitionCheck(gradeMachine(SMOOTH),
        { ...COMPLIANT_ENV, cpuModel: 'AMD Ryzen 7 260' });
    assert.strictEqual(itemFor(result, 'CPU 等級').ok, true);
    assert.strictEqual(result.verdict, '符合');
});

test('15GB measured counts as the 16GB class (iGPU carve-out), 14GB fails', () => {
    const carveOut = competitionCheck(gradeMachine(SMOOTH), { ...COMPLIANT_ENV, totalMemGb: 15 });
    const memItem = itemFor(carveOut, '記憶體');
    assert.strictEqual(memItem.ok, true);
    assert.ok(memItem.note.includes('視同 16'));

    const short = competitionCheck(gradeMachine(SMOOTH), { ...COMPLIANT_ENV, totalMemGb: 14 });
    assert.strictEqual(itemFor(short, '記憶體').ok, false);
    assert.strictEqual(short.verdict, '不符合');
});

test('missing CPU model asks for human review instead of failing', () => {
    const result = competitionCheck(gradeMachine(SMOOTH), { ...COMPLIANT_ENV, cpuModel: null });
    assert.strictEqual(itemFor(result, 'CPU 等級').ok, null);
    assert.strictEqual(result.verdict, '請人工核對');
});

test('a gpu-blocked machine fails through its real (slow) score, not a GPU item', () => {
    // Hardware acceleration off → tfjs falls to the cpu backend → no index.
    const blockedGrade = gradeMachine({ ...SMOOTH, backend: 'cpu', gpuBlocked: true });
    const result = competitionCheck(blockedGrade, {
        ...COMPLIANT_ENV, gpuBlocked: true, gpuClass: 'software',
        renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))',
    });
    assert.strictEqual(result.verdict, '不符合');
    assert.strictEqual(itemFor(result, '效能等級').ok, false);
});

test('a B-tier machine fails the score item', () => {
    const grade = gradeMachine({ ...SMOOTH, handposeMs: 120 });
    const result = competitionCheck(grade, COMPLIANT_ENV);
    assert.strictEqual(itemFor(result, '效能等級').ok, false);
    assert.strictEqual(result.verdict, '不符合');
});

test('a missing CPU single-core probe asks for a retest, not a fail', () => {
    const measurements = { ...SMOOTH };
    delete measurements.cpuSingleMs;
    const result = competitionCheck(gradeMachine(measurements), COMPLIANT_ENV);
    const item = itemFor(result, '單核');
    assert.strictEqual(item.ok, null);
    assert.ok(item.note.includes('重測'));
    assert.strictEqual(result.verdict, '請人工核對');
});
