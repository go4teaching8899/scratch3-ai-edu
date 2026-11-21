'use strict';

// Tests for the sb3 compatibility repair applied when a project is loaded.
// Run: node --test stretch3-electron/test/sb3-compat.test.js
//
// Field case (2026-10): a project saved by Scratch 3.32 opened in this build
// with every sprite's block workspace blank while the program still ran.
// Two independent causes, both repaired on load:
//   1. names carrying characters that are illegal in XML (the workspace is
//      drawn from XML, one bad character anywhere blanks every sprite);
//   2. "stop [other scripts in sprite]" saved without its mutation, which
//      this build's block engine needs to allow a following block.

const test = require('node:test');
const assert = require('node:assert');

const { repairProjectJson } = require('../app/sb3-compat.js');

const stopBlock = (option, next, mutation) => {
    const block = {
        opcode: 'control_stop', next: next, parent: null, inputs: {},
        fields: { STOP_OPTION: [option, null] }, shadow: false, topLevel: true,
    };
    if (mutation) block.mutation = mutation;
    return block;
};

const project = () => ({
    targets: [
        {
            isStage: true, name: 'Stage',
            variables: { gStep: ['step', 0] },
            lists: {},
            broadcasts: { b1: '競爭\u0001機器人', b2: '開始' },
            blocks: {},
        },
        {
            isStage: false, name: '機器人',
            variables: { lStep: ['step\u0007', 0], lOther: ['分數', 0] },
            lists: {},
            broadcasts: {},
            blocks: {
                send: {
                    opcode: 'event_broadcast', next: null, parent: null,
                    inputs: { BROADCAST_INPUT: [1, [11, '競爭\u0001機器人', 'b1']] },
                    fields: {}, shadow: false, topLevel: true,
                },
                recv: {
                    opcode: 'event_whenbroadcastreceived', next: null, parent: null, inputs: {},
                    fields: { BROADCAST_OPTION: ['競爭\u0001機器人', 'b1'] }, shadow: false, topLevel: true,
                },
                setLocal: {
                    opcode: 'data_setvariableto', next: null, parent: null,
                    inputs: { VALUE: [1, [12, 'step\u0007', 'lStep']] },
                    fields: { VARIABLE: ['step\u0007', 'lStep'] }, shadow: false, topLevel: true,
                },
                setGlobal: {
                    opcode: 'data_setvariableto', next: null, parent: null, inputs: {},
                    fields: { VARIABLE: ['step', 'gStep'] }, shadow: false, topLevel: true,
                },
                stopOthers: stopBlock('other scripts in sprite', 'send'),
                stopAll: stopBlock('all', null),
                stopKept: stopBlock('other scripts in sprite', null, { tagName: 'mutation', children: [], hasnext: 'true' }),
            },
        },
    ],
    monitors: [
        { id: 'lStep', opcode: 'data_variable', params: { VARIABLE: 'step\u0007' } },
        { id: 'gStep', opcode: 'data_variable', params: { VARIABLE: 'step' } },
    ],
});

const ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/;

test('no string anywhere keeps an XML-illegal character', () => {
    const json = project();
    repairProjectJson(json);
    assert.ok(!ILLEGAL.test(JSON.stringify(json).replace(/\\u[0-9a-f]{4}/gi, m =>
        String.fromCharCode(parseInt(m.slice(2), 16)))));
});

test('a cleaned broadcast keeps its name everywhere it is referenced', () => {
    const json = project();
    repairProjectJson(json);
    const [stage, sprite] = json.targets;
    assert.strictEqual(stage.broadcasts.b1, '競爭機器人');
    assert.deepStrictEqual(sprite.blocks.send.inputs.BROADCAST_INPUT[1], [11, '競爭機器人', 'b1']);
    assert.deepStrictEqual(sprite.blocks.recv.fields.BROADCAST_OPTION, ['競爭機器人', 'b1']);
});

test('a local variable that collides with a global after cleaning is renamed with its references', () => {
    const json = project();
    repairProjectJson(json);
    const [stage, sprite] = json.targets;
    assert.strictEqual(stage.variables.gStep[0], 'step');
    assert.strictEqual(sprite.variables.lStep[0], 'step_2');
    assert.deepStrictEqual(sprite.blocks.setLocal.fields.VARIABLE, ['step_2', 'lStep']);
    assert.deepStrictEqual(sprite.blocks.setLocal.inputs.VALUE[1], [12, 'step_2', 'lStep']);
    assert.strictEqual(json.monitors[0].params.VARIABLE, 'step_2');
    // the global and its references are untouched
    assert.deepStrictEqual(sprite.blocks.setGlobal.fields.VARIABLE, ['step', 'gStep']);
    assert.strictEqual(json.monitors[1].params.VARIABLE, 'step');
});

test('two broadcasts that become identical are kept distinct (broadcasts match by name)', () => {
    const json = project();
    json.targets[0].broadcasts.b3 = '競爭機器人';
    repairProjectJson(json);
    const names = Object.values(json.targets[0].broadcasts);
    assert.strictEqual(new Set(names).size, names.length, JSON.stringify(names));
    assert.strictEqual(json.targets[0].broadcasts.b3, '競爭機器人');
    assert.strictEqual(json.targets[0].broadcasts.b1, '競爭機器人_2');
    assert.deepStrictEqual(json.targets[1].blocks.recv.fields.BROADCAST_OPTION, ['競爭機器人_2', 'b1']);
});

test('stop blocks saved without a mutation get the one this block engine needs', () => {
    const json = project();
    repairProjectJson(json);
    const blocks = json.targets[1].blocks;
    assert.strictEqual(blocks.stopOthers.mutation.hasnext, 'true');
    assert.strictEqual(blocks.stopOthers.mutation.tagName, 'mutation');
    assert.strictEqual(blocks.stopAll.mutation.hasnext, 'false');
});

test('a stop block that already has a mutation is left alone', () => {
    const json = project();
    const before = JSON.stringify(json.targets[1].blocks.stopKept);
    repairProjectJson(json);
    assert.strictEqual(JSON.stringify(json.targets[1].blocks.stopKept), before);
});

test('a healthy project is returned unchanged', () => {
    const healthy = {
        targets: [{
            isStage: true, name: 'Stage', variables: { a: ['分數', 0] }, lists: { l: ['清單', []] },
            broadcasts: { b: '開始' },
            blocks: { s: stopBlock('all', null, { tagName: 'mutation', children: [], hasnext: 'false' }) },
        }],
        monitors: [],
    };
    const before = JSON.stringify(healthy);
    const report = repairProjectJson(healthy);
    assert.strictEqual(JSON.stringify(healthy), before);
    assert.deepStrictEqual(report, { charactersRemoved: 0, renamed: 0, stopBlocksRestored: 0 });
});

test('the report counts what was repaired', () => {
    const report = repairProjectJson(project());
    assert.ok(report.charactersRemoved >= 5, JSON.stringify(report));
    assert.strictEqual(report.renamed, 1);
    assert.strictEqual(report.stopBlocksRestored, 2);
});

test('a single-sprite import (the json is the sprite itself) is repaired too', () => {
    const sprite = project().targets[1];
    repairProjectJson(sprite, true);
    assert.strictEqual(sprite.variables.lStep[0], 'step');
    assert.strictEqual(sprite.blocks.stopOthers.mutation.hasnext, 'true');
    assert.deepStrictEqual(sprite.blocks.recv.fields.BROADCAST_OPTION, ['競爭機器人', 'b1']);
});

test('malformed input never throws (loading must not be made worse)', () => {
    assert.doesNotThrow(() => repairProjectJson(null));
    assert.doesNotThrow(() => repairProjectJson({}));
    assert.doesNotThrow(() => repairProjectJson({ targets: [null, { blocks: null }] }));
});
