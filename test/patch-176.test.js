'use strict';

// patch-176.js：變數／清單裡的空值（null、undefined）不該讓作品存出去之後打不開。
//   存檔：空值寫成空白文字。載入：檔案裡的 null 先補成空白文字再做格式檢查。
// Run: node --test test/patch-176.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
let out;
test.before(() => {
    const f = path.join(os.tmpdir(), `lib-176-under-test-${process.pid}.js`);
    execFileSync(process.execPath, [path.join(ROOT, 'patch-176.js'), f], { stdio: 'pipe' });
    out = fs.readFileSync(f, 'utf8');
    fs.unlinkSync(f);
});

// 存檔那一段：取出寫進檔案的值的算式（n 是 VM 裡的變數物件）
const savedValue = (kind, value) => {
    const m = out.match(kind === 'variable' ?
        /t\.variables\[o\]=\[n\.name,([^\]]+)\],n\.isCloud/ :
        /t\.lists\[o\]=\[n\.name,(.+?)\]:t\.broadcasts\[o\]=n\.value/);
    assert.ok(m, '找不到存檔算式：' + kind);
    return new Function('n', 'return ' + m[1])({ name: 'x', value });
};
// 載入那一段：格式檢查前的修補函式
const repair = (project) => {
    const head = '/*__nullfix176__*/(';
    const a = out.indexOf(head);
    assert.ok(a > 0, head);
    const b = out.indexOf(')(t);', a);
    new Function('p', 'return (' + out.slice(a + head.length, b) + ')(p)')(project);
    return project;
};

test('存檔：變數是 null 或 undefined 時寫成空白文字', () => {
    assert.strictEqual(savedValue('variable', null), '');
    assert.strictEqual(savedValue('variable', undefined), '');
});

test('存檔：一般的值照舊（0、false、空白文字、文字、數字都不變）', () => {
    for (const v of [0, false, '', '石頭', 3.5, true]) assert.strictEqual(savedValue('variable', v), v);
});

test('存檔：清單裡的空值寫成空白文字，其他項目與順序不變', () => {
    assert.deepStrictEqual(savedValue('list', [null, 1, undefined, '貓', 0]), ['', 1, '', '貓', 0]);
    assert.deepStrictEqual(savedValue('list', []), []);
});

test('載入：舞台與角色變數的 null 補成空白文字，其他變數不動', () => {
    const p = repair({ targets: [
        { variables: { a: ['標籤', null], b: ['分數', 0] }, lists: {} },
        { variables: { c: ['上次標籤', null, true] }, lists: {} }] });
    assert.deepStrictEqual(p.targets[0].variables, { a: ['標籤', ''], b: ['分數', 0] });
    assert.deepStrictEqual(p.targets[1].variables, { c: ['上次標籤', '', true] });
});

test('載入：清單項目的 null 補成空白文字', () => {
    const p = repair({ targets: [{ variables: {}, lists: { l: ['紀錄', [null, '貓', 2, null]] } }] });
    assert.deepStrictEqual(p.targets[0].lists.l, ['紀錄', ['', '貓', 2, '']]);
});

test('載入：單一角色檔（沒有 targets，變數在最外層）也會補', () => {
    const p = repair({ name: 'Sprite1', variables: { a: ['標籤', null] }, lists: { l: ['x', [null]] } });
    assert.deepStrictEqual(p.variables.a, ['標籤', '']);
    assert.deepStrictEqual(p.lists.l, ['x', ['']]);
});

test('載入：形狀不對的內容不出錯也不亂改（交給原本的格式檢查去拒絕）', () => {
    for (const p of [null, 'x', {}, { targets: 'x' }, { targets: [null, 3, { variables: 'x', lists: { l: ['x', 'y'] } }] },
        { objName: 'Stage', variables: [{ name: 'a', value: null }] }]) {
        const before = JSON.stringify(p);
        assert.doesNotThrow(() => repair(p));
        assert.strictEqual(JSON.stringify(p), before);
    }
});

test('守門：舊的存檔寫法不在了；1.7.5 的修正還在', () => {
    assert.strictEqual(out.split('t.variables[o]=[n.name,n.value]').length - 1, 0);
    assert.strictEqual(out.split('t.lists[o]=[n.name,n.value]').length - 1, 0);
    assert.strictEqual(out.split('/*__nullfix176__*/').length - 1, 1);
    assert.strictEqual(out.split('else t.counts&&t.counts[e.LABEL]>0&&').length - 1, 1);
});
