'use strict';

// Tests for the pure scoring layer of the F2 performance check.
// Run: node --test stretch3-electron/test/benchmark-score.test.js
//
// The module under test must stay free of DOM / tfjs / filesystem access so it
// can be exercised here in plain Node and re-used verbatim in the renderer.
//
// Two independent outputs, because one number could not answer both questions:
//   tier  (A/B/C/D) — can this machine run the lesson? Absolute, weakest-link.
//   index (0–100)   — how fast is it relative to other machines? Log scale.

const test = require('node:test');
const assert = require('node:assert');

const { gradeMachine, verdictOf, teachingPlan, performanceIndex, BANDS, TIERS, INDEX } =
    require('../app/benchmark-score.js');

const SMOOTH = {
    backend: 'webgl',
    mobilenetMs: 20, facemeshMs: 30, handposeMs: 40,
    stageFps: 60, inputLagMs: 20, coldLoadMs: 3000,
    cpuSingleMs: 150,
};

const planFor = measurements => gradeMachine(measurements).plan;

test('every band carries a label and three ordered boundaries', () => {
    for (const key of Object.keys(BANDS)) {
        const band = BANDS[key];
        assert.ok(band.label, `${key} has no label`);
        if (band.higherIsBetter) assert.ok(band.smooth > band.usable && band.usable > band.marginal, key);
        else assert.ok(band.smooth < band.usable && band.usable < band.marginal, key);
    }
});

test('every tier carries a score-free meaning for the on-screen legend', () => {
    for (const key of ['A', 'B', 'C', 'D']) {
        assert.ok(TIERS[key].label, `tier ${key} has no label`);
        assert.ok(TIERS[key].meaning && TIERS[key].meaning.length > 10, `tier ${key} meaning too thin`);
    }
});

test('verdictOf reads the raw measurement in the right direction', () => {
    assert.strictEqual(verdictOf(35, BANDS.mobilenetMs), '順暢');
    assert.strictEqual(verdictOf(36, BANDS.mobilenetMs), '可用');
    assert.strictEqual(verdictOf(160, BANDS.mobilenetMs), '勉強');
    assert.strictEqual(verdictOf(161, BANDS.mobilenetMs), '不建議');
    assert.strictEqual(verdictOf(50, BANDS.stageFps), '順暢');
    assert.strictEqual(verdictOf(49, BANDS.stageFps), '可用');
    assert.strictEqual(verdictOf(22, BANDS.stageFps), '勉強');
    assert.strictEqual(verdictOf(21, BANDS.stageFps), '不建議');
    assert.strictEqual(verdictOf(null, BANDS.mobilenetMs), '未測');
});

// ---- tier: the weakest link decides, because a dead module is a dead lesson ----

test('a machine where everything is 順暢 is tier A', () => {
    assert.strictEqual(gradeMachine(SMOOTH).tier, 'A');
});

test('one merely 可用 module pulls the whole machine to B', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, handposeMs: 120 }).tier, 'B');
});

test('one 勉強 module pulls the whole machine to C', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, handposeMs: 200 }).tier, 'C');
});

test('a non-critical module that is unusable lands at C, not D', () => {
    const result = gradeMachine({ ...SMOOTH, handposeMs: 600 });
    assert.strictEqual(result.tier, 'C');
    assert.ok(result.tierReason.includes(BANDS.handposeMs.label), result.tierReason);
});

test('an unusable ML2Scratch is D — every lesson is built on it', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, mobilenetMs: 161 }).tier, 'D');
});

test('an unusable input response is D — students cannot operate the machine', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, inputLagMs: 501 }).tier, 'D');
});

test('no WebGL is D no matter how good the other numbers look', () => {
    const result = gradeMachine({ ...SMOOTH, backend: 'cpu' });
    assert.strictEqual(result.tier, 'D');
    assert.ok(result.redFlags.some(flag => flag.includes('驅動')), JSON.stringify(result.redFlags));
});

test('a run with nothing measured is D rather than silently optimistic', () => {
    assert.strictEqual(gradeMachine({ backend: 'webgl' }).tier, 'D');
});

test('a stage that drops below 22fps pulls the tier down too', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, stageFps: 18 }).tier, 'C');
});

// Model load time is reported but must not move the tier: on a second run it
// reads a warm OS cache and is meaningless.
test('a slow cold load does not change the tier', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, coldLoadMs: 40000 }).tier, 'A');
});

test('a skipped module does not drag the tier down', () => {
    const result = gradeMachine({ ...SMOOTH, handposeMs: null });
    assert.strictEqual(result.tier, 'A');
    assert.strictEqual(result.parts.find(p => p.key === 'handposeMs').verdict, '未測');
});

// ---- CPU single-core speed: a cap, not a weakest-link item ----
//
// Field case that forced this: an 8-core 1.1GHz N-series machine graded B
// (inference runs on the iGPU, the synthetic stage loop is light) but the real
// Scratch GUI — React, block editing, VM stepping — is single-thread bound and
// crawled. A machine whose single core is that slow must not grade above C,
// but a healthy CPU must not lift or lower anything.

test('a slow single core caps an otherwise-A machine at C', () => {
    const result = gradeMachine({ ...SMOOTH, cpuSingleMs: 700 });
    assert.strictEqual(result.tier, 'C');
    assert.ok(result.tierReason.includes('CPU'), result.tierReason);
});

test('a very slow single core still caps at C, not D — modules may still run', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, cpuSingleMs: 1500 }).tier, 'C');
});

test('a merely 可用 single core does not move the tier at all', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, cpuSingleMs: 500 }).tier, 'A');
});

test('an unmeasured single core leaves old reports ungraded on CPU', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, cpuSingleMs: null }).tier, 'A');
});

test('the CPU cap does not soften an existing D verdict', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, mobilenetMs: 161, cpuSingleMs: 1500 }).tier, 'D');
});

test('the CPU cap moves the index into the capped C band too', () => {
    const result = gradeMachine({ ...SMOOTH, cpuSingleMs: 1500 });
    assert.strictEqual(result.tier, 'C');
    assert.ok(result.index >= 50 && result.index <= 69, `index ${result.index}`);
});

test('a slow single core produces a caution about a sluggish interface', () => {
    const plan = planFor({ ...SMOOTH, cpuSingleMs: 700 });
    assert.ok(plan.cautions.some(t => t.includes('頓')), JSON.stringify(plan.cautions));
});

// The field machine that exposed the gap also ran a 4K panel at 300% scale on
// a weak iGPU — nine times the pixels of a plain 1080p screen. That is advice,
// not grading, and only worth saying on machines that actually strain: a slow
// single core at high scale gets the flag, a fast machine does not get nagged.
test('a high display scale on a slow machine flags advice to lower it', () => {
    const result = gradeMachine({ ...SMOOTH, devicePixelRatio: 3, cpuSingleMs: 500 });
    assert.ok(result.redFlags.some(f => f.includes('縮放')), JSON.stringify(result.redFlags));
});

test('a fast machine at high scale is not nagged about scaling', () => {
    const result = gradeMachine({ ...SMOOTH, devicePixelRatio: 3, cpuSingleMs: 150 });
    assert.ok(!result.redFlags.some(f => f.includes('縮放')), JSON.stringify(result.redFlags));
});

test('a normal display scale produces no scaling flag', () => {
    const result = gradeMachine({ ...SMOOTH, devicePixelRatio: 1.25, cpuSingleMs: 500 });
    assert.ok(!result.redFlags.some(f => f.includes('縮放')), JSON.stringify(result.redFlags));
});

// ---- banded index: the tier decides the score range, the index moves inside
// it. Competition specs need "A = 85 or above" to be literally true. ----

test('every tier declares a score range, contiguous from 100 down to 0', () => {
    assert.deepStrictEqual(TIERS.A.range, [85, 100]);
    assert.deepStrictEqual(TIERS.B.range, [70, 84]);
    assert.deepStrictEqual(TIERS.C.range, [50, 69]);
    assert.deepStrictEqual(TIERS.D.range, [0, 49]);
});

test('an A machine scores inside the A range', () => {
    const result = gradeMachine(SMOOTH);
    assert.strictEqual(result.tier, 'A');
    assert.ok(result.index >= 85 && result.index <= 100, `index ${result.index}`);
});

test('a B machine scores inside the B range', () => {
    const result = gradeMachine({ ...SMOOTH, handposeMs: 120 });
    assert.strictEqual(result.tier, 'B');
    assert.ok(result.index >= 70 && result.index <= 84, `index ${result.index}`);
});

test('a C machine scores inside the C range', () => {
    const result = gradeMachine({ ...SMOOTH, handposeMs: 200 });
    assert.strictEqual(result.tier, 'C');
    assert.ok(result.index >= 50 && result.index <= 69, `index ${result.index}`);
});

test('a vetoed D machine with measurements scores inside the D range', () => {
    const result = gradeMachine({ ...SMOOTH, inputLagMs: 501 });
    assert.strictEqual(result.tier, 'D');
    assert.ok(result.index >= 0 && result.index <= 49, `index ${result.index}`);
});

test('a faster A machine still outscores a slower A machine', () => {
    const fast = gradeMachine(SMOOTH).index;
    const slower = gradeMachine({ ...SMOOTH, mobilenetMs: 34, facemeshMs: 49, handposeMs: 99 }).index;
    assert.ok(fast > slower, `${fast} vs ${slower}`);
});

// ---- real RAM from the main process (renderer caps deviceMemory at 8) ----

test('real RAM below 16GB gets a competition-spec caution', () => {
    const result = gradeMachine({ ...SMOOTH, totalMemGb: 8 });
    assert.ok(result.redFlags.some(f => f.includes('16 GB')), JSON.stringify(result.redFlags));
});

test('real RAM of 16GB or more is not flagged', () => {
    const result = gradeMachine({ ...SMOOTH, totalMemGb: 16 });
    assert.ok(!result.redFlags.some(f => f.includes('16 GB')), JSON.stringify(result.redFlags));
});

test('a 16GB machine that reads 15GB (iGPU carve-out) is not flagged', () => {
    const result = gradeMachine({ ...SMOOTH, totalMemGb: 15 });
    assert.ok(!result.redFlags.some(f => f.includes('16 GB')), JSON.stringify(result.redFlags));
});

test('real RAM of 14GB is still flagged', () => {
    const result = gradeMachine({ ...SMOOTH, totalMemGb: 14 });
    assert.ok(result.redFlags.some(f => f.includes('16 GB')), JSON.stringify(result.redFlags));
});

// ---- gpu fairness block: the slowness is intentional, say so ----

test('a gpu-blocked machine explains itself instead of blaming drivers', () => {
    const result = gradeMachine({ ...SMOOTH, backend: 'cpu', gpuBlocked: true });
    assert.ok(result.redFlags.some(f => f.includes('封鎖')), JSON.stringify(result.redFlags));
    assert.ok(!result.redFlags.some(f => f.includes('顯示驅動沒裝')), JSON.stringify(result.redFlags));
});

// ---- index: must keep separating machines that the tier lumps together ----

test('the reference workload scores exactly 100', () => {
    assert.strictEqual(performanceIndex(INDEX.referenceMs), 100);
});

test('each ten-fold slowdown costs a fixed number of index points', () => {
    assert.strictEqual(performanceIndex(INDEX.referenceMs * 10), 100 - INDEX.decadeDrop);
});

test('the index is clamped to 0–100 at both ends', () => {
    assert.strictEqual(performanceIndex(INDEX.referenceMs / 100), 100);
    assert.strictEqual(performanceIndex(INDEX.referenceMs * 10000), 0);
});

test('the index never returns the same number for a 4x speed difference', () => {
    // This is the defect the old weighted average had: 1x and 4x both scored 100.
    const fast = performanceIndex(INDEX.referenceMs);
    const slower = performanceIndex(INDEX.referenceMs * 4);
    assert.ok(fast - slower >= 20,
        `a 4x slowdown moved the index by only ${fast - slower} points`);
});

test('the index is strictly monotonic across the useful range', () => {
    const totals = [40, 80, 160, 320, 640, 1280];
    const indices = totals.map(performanceIndex);
    for (let i = 1; i < indices.length; i++) {
        assert.ok(indices[i] < indices[i - 1],
            `index did not fall from ${totals[i - 1]}ms (${indices[i - 1]}) to ${totals[i]}ms (${indices[i]})`);
    }
});

test('gradeMachine maps the raw speed index into the tier band', () => {
    const result = gradeMachine(SMOOTH);
    const raw = performanceIndex(20 + 30 + 40);
    assert.strictEqual(result.index, Math.round(85 + raw * 15 / 100));
});

test('the index is null when a model was not measured, never a guess', () => {
    assert.strictEqual(gradeMachine({ ...SMOOTH, handposeMs: null }).index, null);
    assert.strictEqual(gradeMachine({ backend: 'cpu' }).index, null);
});

// ---- the plain-language plan, derived from the per-module verdicts ----

test('a machine that aces everything is told all three modules are fine', () => {
    const plan = planFor(SMOOTH);
    assert.strictEqual(plan.avoid.length, 0);
    assert.strictEqual(plan.usable.length, 3);
    assert.ok(plan.summary.includes('三個'), plan.summary);
});

test('an unusable module is named in "do not use", the healthy ones in "use"', () => {
    const plan = planFor({ ...SMOOTH, handposeMs: 600 });
    assert.deepStrictEqual(plan.avoid, [BANDS.handposeMs.label]);
    assert.ok(plan.usable.includes(BANDS.mobilenetMs.label));
    assert.ok(plan.summary.includes('不要使用'), plan.summary);
});

test('a 勉強 module lands in "use with care", not in "do not use"', () => {
    const plan = planFor({ ...SMOOTH, handposeMs: 260 });
    assert.deepStrictEqual(plan.limited, [BANDS.handposeMs.label]);
    assert.strictEqual(plan.avoid.length, 0);
});

test('a module that was never measured is listed as untested, not as broken', () => {
    const plan = planFor({ ...SMOOTH, handposeMs: null });
    assert.deepStrictEqual(plan.untested, [BANDS.handposeMs.label]);
    assert.strictEqual(plan.avoid.length, 0);
});

test('slow input response produces a caution about editing while detecting', () => {
    const plan = planFor({ ...SMOOTH, inputLagMs: 400 });
    assert.ok(plan.cautions.some(t => t.includes('停止')), JSON.stringify(plan.cautions));
});

test('a dropping stage frame rate produces a caution about the stage', () => {
    const plan = planFor({ ...SMOOTH, stageFps: 18 });
    assert.ok(plan.cautions.some(t => t.includes('舞台')), JSON.stringify(plan.cautions));
});

test('a slow model load produces a caution about warming up before class', () => {
    const plan = planFor({ ...SMOOTH, coldLoadMs: 25000 });
    assert.ok(plan.cautions.some(t => t.includes('綠旗')), JSON.stringify(plan.cautions));
});

test('a machine with nothing measured says so instead of recommending modules', () => {
    const plan = planFor({ backend: 'cpu' });
    assert.strictEqual(plan.usable.length, 0);
    assert.ok(plan.summary.includes('無法'), plan.summary);
});

test('teachingPlan works standalone on a parts array', () => {
    const parts = gradeMachine(SMOOTH).parts;
    assert.deepStrictEqual(teachingPlan(parts), gradeMachine(SMOOTH).plan);
});

test('gradeMachine does not mutate the measurements it is handed', () => {
    const input = { ...SMOOTH };
    const snapshot = JSON.stringify(input);
    gradeMachine(input);
    assert.strictEqual(JSON.stringify(input), snapshot);
});
