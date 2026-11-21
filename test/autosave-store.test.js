'use strict';

// 1.6.9：autosave-store.js（自動儲存的磁碟端＋HTTP 端點；啟動時輪替保留上一次的檔）。
// Run: node --test test/autosave-store.test.js

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const Store = require('../autosave-store.js');

const TOKEN = 'a'.repeat(48);
const mkdir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'autosave-test-'));
// 最小的合法 zip 外觀：PK 開頭、結尾有 End Of Central Directory
const zip = (filler) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(filler || 'payload'),
    Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(18)]);
const ls = (dir) => fs.readdirSync(dir).sort();

function serve(opts) {
    const handler = Store.makeHandler(opts);
    const fallthrough = [];
    const server = http.createServer((req, res) => {
        if (handler(req, res)) return;
        fallthrough.push(req.url);
        res.writeHead(418); res.end('static');
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
        fallthrough,
        port: server.address().port,
        close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }),
        request(method, url, body, headers) {
            return new Promise((res, rej) => {
                const req = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method,
                    headers: Object.assign({}, headers) }, (r) => {
                    const chunks = [];
                    r.on('data', c => chunks.push(c));
                    r.on('end', () => res({ status: r.statusCode, body: Buffer.concat(chunks), headers: r.headers }));
                });
                req.on('error', rej);
                if (body) req.write(body);
                req.end();
            });
        },
    })));
}
const auth = { 'X-Autosave-Token': TOKEN };

test('safeMachineName：只留安全字元，空的給預設', () => {
    assert.strictEqual(Store.safeMachineName('CLASSROOM-PC01'), 'CLASSROOM-PC01');
    assert.strictEqual(Store.safeMachineName('電腦 01/..\\x'), '___01_.._x');
    assert.strictEqual(Store.safeMachineName('..'), 'PC');
    assert.strictEqual(Store.safeMachineName(''), 'PC');
    assert.ok(!/[\\/]/.test(Store.safeMachineName('a/b\\c')));
});

test('resolveDir：exe 旁可寫就用它（帶電腦名稱）；不可寫退回暫存資料夾；都不行回傳 null', () => {
    const base = mkdir(); const tmp = mkdir();
    const a = Store.resolveDir({ baseDir: base, hostname: 'PC-01', tmpDir: tmp });
    assert.deepStrictEqual(a, { dir: path.join(base, Store.DIRNAME, 'PC-01'), fallback: false });
    assert.ok(fs.statSync(a.dir).isDirectory());
    assert.deepStrictEqual(ls(a.dir), [], '探測檔不留下');

    // 「不能寫」：路徑中間是一個檔案，mkdir 一定失敗（等同唯讀資料夾）
    const blocker = path.join(base, 'blocker.txt'); fs.writeFileSync(blocker, 'x');
    const b = Store.resolveDir({ baseDir: blocker, hostname: 'PC-01', tmpDir: tmp });
    assert.deepStrictEqual(b, { dir: path.join(tmp, Store.DIRNAME, 'PC-01'), fallback: true });

    const c = Store.resolveDir({ preferred: path.join(blocker, 'sub'), baseDir: base, hostname: 'PC-01', tmpDir: tmp });
    assert.strictEqual(c.fallback, true, '指定的首選資料夾不能寫也退回暫存');

    const d = Store.resolveDir({ preferred: path.join(tmp, 'mine'), baseDir: base, hostname: 'PC-01', tmpDir: tmp });
    assert.deepStrictEqual(d, { dir: path.join(tmp, 'mine'), fallback: false });

    assert.strictEqual(Store.resolveDir({ baseDir: blocker, hostname: 'x', tmpDir: path.join(blocker, 't') }), null);
    assert.strictEqual(Store.resolveDir({ baseDir: null, hostname: 'x', tmpDir: null }), null);
});

test('writeFileAtomic：先寫 .tmp 再 rename，不留 .tmp／.bak', () => {
    const dir = mkdir();
    assert.ok(Store.writeFileAtomic(dir, 'autosave.json', 'one'));
    assert.deepStrictEqual(ls(dir), ['autosave.json']);
    assert.ok(Store.writeFileAtomic(dir, 'autosave.json', 'two'));
    assert.ok(Store.writeFileAtomic(dir, 'autosave.json', 'three'));
    assert.deepStrictEqual(ls(dir), ['autosave.json']);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'autosave.json'), 'utf8'), 'three');
    assert.strictEqual(Store.writeFileAtomic(path.join(dir, 'nope', 'deeper'), 'autosave.json', 'x'), false, '寫不了只回 false，不丟例外');
});

test('isZipFile：要 PK 開頭且有結尾記錄；截斷的、不存在的都不算', () => {
    const dir = mkdir();
    const f = (name, data) => { const p = path.join(dir, name); fs.writeFileSync(p, data); return p; };
    assert.strictEqual(Store.isZipFile(f('ok.sb3', zip())), true);
    assert.strictEqual(Store.isZipFile(f('cut.sb3', zip().subarray(0, 9))), false);
    assert.strictEqual(Store.isZipFile(f('nohead.sb3', Buffer.concat([Buffer.from('XX'), zip()]))), false);
    assert.strictEqual(Store.isZipFile(f('text.sb3', 'hello this is not a zip file at all')), false);
    assert.strictEqual(Store.isZipFile(f('empty.sb3', '')), false);
    assert.strictEqual(Store.isZipFile(path.join(dir, 'missing.sb3')), false);
});

test('已拿掉的復原功能：模組不再匯出', () => {
    for (const k of ['recoveryCandidate', 'markClean', 'discard', 'resolveReadable']) assert.strictEqual(Store[k], undefined, k);
});

// 把檔案的修改時間設成指定的本地時間
const touch = (file, y, mo, d, h, mi, s) => { const t = new Date(y, mo - 1, d, h, mi, s); fs.utimesSync(file, t, t); };
const put = (dir, tag, when) => {
    fs.writeFileSync(path.join(dir, Store.SB3), zip(tag));
    fs.writeFileSync(path.join(dir, Store.ML2), '{"tag":"' + tag + '"}');
    fs.writeFileSync(path.join(dir, Store.META), JSON.stringify({ title: tag }));
    for (const n of [Store.SB3, Store.ML2, Store.META]) touch(path.join(dir, n), ...when);
};

test('rotateOnStartup：上一次的三個檔改名成 autosave-prev-<作品檔修改時間>，內容不變', () => {
    const dir = mkdir();
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 0, removed: 0 }, '空資料夾');
    assert.deepStrictEqual(Store.rotateOnStartup(path.join(dir, 'missing')), { rotated: 0, removed: 0 }, '資料夾不存在也不丟例外');
    put(dir, 'first', [2026, 11, 18, 9, 5, 7]);
    touch(path.join(dir, Store.META), 2026, 11, 18, 9, 5, 9);      // 資訊檔晚 2 秒寫完：仍跟作品檔同一組
    fs.writeFileSync(path.join(dir, Store.SB3 + '.tmp'), 'half');
    fs.writeFileSync(path.join(dir, Store.CRASH_LOG), 'log');
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 3, removed: 0 });
    assert.deepStrictEqual(ls(dir), ['autosave-prev-20261118-090507-ml2.json', 'autosave-prev-20261118-090507.json', 'autosave-prev-20261118-090507.sb3', 'crash-log.txt']);
    assert.ok(fs.readFileSync(path.join(dir, 'autosave-prev-20261118-090507.sb3')).equals(zip('first')));
    assert.strictEqual(fs.readFileSync(path.join(dir, 'autosave-prev-20261118-090507-ml2.json'), 'utf8'), '{"tag":"first"}');
    assert.ok(Store.isZipFile(path.join(dir, 'autosave-prev-20261118-090507.sb3')));
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 0, removed: 0 }, '沒有新的自動儲存：再啟動一次什麼都不動');
});

test('rotateOnStartup：只留最近 3 組，更舊的刪掉；只有部分檔也照輪替', () => {
    const dir = mkdir();
    for (let i = 1; i <= 5; i++) {
        put(dir, 'v' + i, [2026, 11, 18, 10, i, 0]);
        if (i === 4) fs.unlinkSync(path.join(dir, Store.ML2));       // 這一組沒有學習資料
        const r = Store.rotateOnStartup(dir);
        assert.strictEqual(r.rotated, i === 4 ? 2 : 3);
    }
    assert.deepStrictEqual(ls(dir), [
        'autosave-prev-20261118-100300-ml2.json', 'autosave-prev-20261118-100300.json', 'autosave-prev-20261118-100300.sb3',
        'autosave-prev-20261118-100400.json', 'autosave-prev-20261118-100400.sb3',
        'autosave-prev-20261118-100500-ml2.json', 'autosave-prev-20261118-100500.json', 'autosave-prev-20261118-100500.sb3']);
    assert.ok(fs.readFileSync(path.join(dir, 'autosave-prev-20261118-100500.sb3')).equals(zip('v5')));
    // 只有學習資料與資訊檔（作品檔不見）：用學習資料的時間
    fs.writeFileSync(path.join(dir, Store.ML2), '{}'); touch(path.join(dir, Store.ML2), 2026, 11, 18, 11, 0, 0);
    assert.strictEqual(Store.rotateOnStartup(dir, 1).rotated, 1);
    assert.deepStrictEqual(ls(dir), ['autosave-prev-20261118-110000-ml2.json'], 'keep=1 只留最新一組');
    // 別的檔不會被當成舊組刪掉
    fs.writeFileSync(path.join(dir, 'autosave-prev-mine.sb3'), 'x'); fs.writeFileSync(path.join(dir, '我的作品.sb3'), 'x');
    Store.rotateOnStartup(dir, 1);
    assert.ok(fs.existsSync(path.join(dir, 'autosave-prev-mine.sb3')) && fs.existsSync(path.join(dir, '我的作品.sb3')));
});

test('rotateOnStartup：電腦時鐘倒退，剛改名的這一組仍保留，其餘舊組最多再留 2 組', () => {
    const dir = mkdir();
    // 先有 4 次正常的啟動（時鐘正確，2026 年）→ 留 3 組
    for (let i = 1; i <= 4; i++) { put(dir, 'new' + i, [2026, 11, 18, 10, i, 0]); Store.rotateOnStartup(dir); }
    assert.deepStrictEqual(ls(dir).filter(f => /\.sb3$/.test(f)),
        ['autosave-prev-20261118-100200.sb3', 'autosave-prev-20261118-100300.sb3', 'autosave-prev-20261118-100400.sb3']);
    // 時鐘倒退到 2020 年之後存的一份：時間比所有舊組都早
    put(dir, 'back', [2020, 1, 1, 0, 0, 30]);
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 3, removed: 3 });
    assert.deepStrictEqual(ls(dir), [
        'autosave-prev-20200101-000030-ml2.json', 'autosave-prev-20200101-000030.json', 'autosave-prev-20200101-000030.sb3',
        'autosave-prev-20261118-100300-ml2.json', 'autosave-prev-20261118-100300.json', 'autosave-prev-20261118-100300.sb3',
        'autosave-prev-20261118-100400-ml2.json', 'autosave-prev-20261118-100400.json', 'autosave-prev-20261118-100400.sb3']);
    assert.ok(fs.readFileSync(path.join(dir, 'autosave-prev-20200101-000030.sb3')).equals(zip('back')), '剛改名的這一組內容不變');
    // 沒有新的自動儲存就再啟動：三組都留（這時沒有「剛改名的」，照時間留 3 組）
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 0, removed: 0 });
    // 時鐘還是錯的，再存一份更早的：新的這一組留下，上一份倒退時存的因為時間最舊而被換掉
    put(dir, 'back2', [2019, 6, 1, 0, 0, 0]);
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 3, removed: 3 });
    assert.deepStrictEqual(ls(dir).filter(f => /\.sb3$/.test(f)),
        ['autosave-prev-20190601-000000.sb3', 'autosave-prev-20261118-100300.sb3', 'autosave-prev-20261118-100400.sb3']);
    // keep=1：只留剛改名的這一組，即使它的時間最舊
    put(dir, 'back3', [2018, 1, 1, 0, 0, 0]);
    Store.rotateOnStartup(dir, 1);
    assert.deepStrictEqual(ls(dir), ['autosave-prev-20180101-000000-ml2.json', 'autosave-prev-20180101-000000.json', 'autosave-prev-20180101-000000.sb3']);
});

test('rotateOnStartup：同一個時間已有舊組時不覆蓋，檔名加序號', () => {
    const dir = mkdir();
    const when = [2026, 11, 18, 12, 0, 0];
    put(dir, 'a', when);
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 3, removed: 0 });
    put(dir, 'b', when);                                              // 修改時間同一秒（時鐘倒退或手動調時間）
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 3, removed: 0 });
    assert.deepStrictEqual(ls(dir), [
        'autosave-prev-20261118-120000-2-ml2.json', 'autosave-prev-20261118-120000-2.json', 'autosave-prev-20261118-120000-2.sb3',
        'autosave-prev-20261118-120000-ml2.json', 'autosave-prev-20261118-120000.json', 'autosave-prev-20261118-120000.sb3']);
    assert.ok(fs.readFileSync(path.join(dir, 'autosave-prev-20261118-120000.sb3')).equals(zip('a')), '先前那一組沒有被蓋掉');
    assert.ok(fs.readFileSync(path.join(dir, 'autosave-prev-20261118-120000-2.sb3')).equals(zip('b')));
    assert.strictEqual(fs.readFileSync(path.join(dir, 'autosave-prev-20261118-120000-2-ml2.json'), 'utf8'), '{"tag":"b"}');
    // 舊組只有學習資料檔占了名字、這次只有作品檔：整組一起換序號，不會兩組混在同一個名字下
    const dir2 = mkdir();
    fs.writeFileSync(path.join(dir2, 'autosave-prev-20261118-120000-ml2.json'), '{"tag":"old"}');
    fs.writeFileSync(path.join(dir2, Store.SB3), zip('c')); touch(path.join(dir2, Store.SB3), ...when);
    assert.strictEqual(Store.rotateOnStartup(dir2).rotated, 1);
    assert.deepStrictEqual(ls(dir2), ['autosave-prev-20261118-120000-2.sb3', 'autosave-prev-20261118-120000-ml2.json']);
    // 連撞兩次：-3、-4；保留規則照舊（剛改名的＋2 組舊的，同一個時間裡序號大的算新）
    put(dir, 'c', when);
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 3, removed: 0 });
    put(dir, 'd', when);
    assert.deepStrictEqual(Store.rotateOnStartup(dir), { rotated: 3, removed: 3 });
    assert.deepStrictEqual(ls(dir).filter(f => /\.sb3$/.test(f)),
        ['autosave-prev-20261118-120000-2.sb3', 'autosave-prev-20261118-120000-3.sb3', 'autosave-prev-20261118-120000-4.sb3']);
    assert.ok(fs.readFileSync(path.join(dir, 'autosave-prev-20261118-120000-4.sb3')).equals(zip('d')));
});

test('rotateOnStartup：同一秒的序號有空缺時不回填，新的一組永遠拿最大序號＋1，下一輪也不會被當成較舊刪掉', () => {
    const dir = mkdir();
    const when = [2026, 11, 18, 12, 0, 0];
    // 基本名那組被手動移走，只剩 -2、-3
    for (const s of ['-2', '-3']) fs.writeFileSync(path.join(dir, 'autosave-prev-20261118-120000' + s + '.sb3'), zip('old' + s));
    put(dir, 'new', when);
    Store.rotateOnStartup(dir);
    assert.ok(fs.readFileSync(path.join(dir, 'autosave-prev-20261118-120000-4.sb3')).equals(zip('new')), '拿 -4，不回填基本名');
    // 下一次啟動輪替別的時間：剛才那份（-4）是同一秒裡最新的，要留；被刪的是最舊的 -2
    put(dir, 'next', [2026, 11, 18, 12, 0, 1]);
    Store.rotateOnStartup(dir);
    assert.deepStrictEqual(ls(dir).filter(f => /\.sb3$/.test(f)),
        ['autosave-prev-20261118-120000-3.sb3', 'autosave-prev-20261118-120000-4.sb3', 'autosave-prev-20261118-120001.sb3']);
});

test('rotateOnStartup：只改名成功一部分（作品檔被占用）時，殘缺的這組照留但不占名額，舊組仍留 3 組', () => {
    const dir = mkdir();
    for (let i = 1; i <= 3; i++) { put(dir, 'old' + i, [2026, 11, 18, 10, i, 0]); Store.rotateOnStartup(dir); }
    put(dir, 'now', [2026, 11, 18, 11, 0, 0]);
    const real = fs.renameSync;
    fs.renameSync = (a, b) => { if (path.basename(a) === Store.SB3) { const e = new Error('EBUSY'); e.code = 'EBUSY'; throw e; } return real(a, b); };
    let r;
    try { r = Store.rotateOnStartup(dir); } finally { fs.renameSync = real; }
    assert.deepStrictEqual(r, { rotated: 2, removed: 0 });
    assert.deepStrictEqual(ls(dir).filter(f => /^autosave-prev-/.test(f) && /\.sb3$/.test(f)),
        ['autosave-prev-20261118-100100.sb3', 'autosave-prev-20261118-100200.sb3', 'autosave-prev-20261118-100300.sb3']);
    assert.ok(fs.existsSync(path.join(dir, 'autosave-prev-20261118-110000-ml2.json')) && fs.existsSync(path.join(dir, Store.SB3)));
});

test('appendCrashLog：一行一筆、換行與 tab 不會弄亂格式、寫不了回 false', () => {
    const dir = mkdir();
    assert.ok(Store.appendCrashLog(dir, { time: '2026-11-17T00:00:00.000Z', kind: 'render-process-gone', version: '1.6.9', reason: 'crashed', exitCode: -1073741819, mainRss: '120MB' }));
    assert.ok(Store.appendCrashLog(dir, { time: 't2', kind: 'uncaughtException', reason: 'Error: boom\n    at x\tat y', exitCode: undefined }));
    const lines = fs.readFileSync(path.join(dir, Store.CRASH_LOG), 'utf8').split('\r\n').filter(Boolean);
    assert.strictEqual(lines.length, 2);
    assert.strictEqual(lines[0], '2026-11-17T00:00:00.000Z\trender-process-gone\tversion=1.6.9\treason=crashed\texitCode=-1073741819\tmainRss=120MB');
    assert.strictEqual(lines[1], 't2\tuncaughtException\treason=Error: boom at x at y\texitCode=');
    assert.strictEqual(Store.appendCrashLog(path.join(dir, 'missing', 'x'), { time: 't', kind: 'k' }), false);
});

test('tokenOk／isAllowedFile', () => {
    assert.strictEqual(Store.tokenOk(TOKEN, TOKEN), true);
    assert.strictEqual(Store.tokenOk(TOKEN + 'x', TOKEN), false);
    assert.strictEqual(Store.tokenOk(undefined, TOKEN), false);
    assert.strictEqual(Store.tokenOk('', ''), false, '空 token 一律不過');
    assert.strictEqual(Store.tokenOk('short', 'short'), false, '太短的 token 不算數');
    assert.strictEqual(Store.tokenOk([TOKEN], TOKEN), false);
    for (const ok of ['autosave.sb3', 'autosave-ml2.json']) assert.strictEqual(Store.isAllowedFile(ok), true);
    for (const bad of ['autosave.json', 'crash-log.txt', '../autosave.sb3', 'autosave.sb3.bak', 'AUTOSAVE.SB3', '', 'discard', 'x/autosave.sb3', 'autosave-prev-20261118-090507.sb3']) assert.strictEqual(Store.isAllowedFile(bad), false, bad);
});

test('端點：不是 /__autosave/ 的請求交回靜態伺服器', async () => {
    const dir = mkdir();
    const s = await serve({ getDir: () => dir, token: TOKEN, version: '1.6.9' });
    try {
        assert.strictEqual((await s.request('GET', '/index.html')).status, 418);
        assert.strictEqual((await s.request('GET', '/__autosaveX/autosave.sb3', null, auth)).status, 418);
        assert.deepStrictEqual(s.fallthrough, ['/index.html', '/__autosaveX/autosave.sb3']);
    } finally { await s.close(); }
});

test('端點：token 缺少或錯誤一律 403，而且不碰磁碟', async () => {
    const dir = mkdir();
    fs.writeFileSync(path.join(dir, Store.SB3), zip());
    Store.writeMeta(dir, { title: 'x', time: 't', version: 'v' });
    const before = ls(dir);
    const s = await serve({ getDir: () => dir, token: TOKEN, version: '1.6.9' });
    try {
        const cases = [
            ['GET', '/__autosave/autosave.sb3', null, {}],
            ['GET', '/__autosave/autosave.sb3', null, { 'X-Autosave-Token': 'wrong' }],
            ['GET', '/__autosave/autosave.sb3?t=' + TOKEN, null, {}],
            ['POST', '/__autosave/autosave.sb3', zip('evil'), {}],
            ['POST', '/__autosave/autosave.sb3', zip('evil'), { 'X-Autosave-Token': TOKEN.slice(0, -1) }],
            ['POST', '/__autosave/autosave-ml2.json', '{}', { 'X-Autosave-Token': '' }],
            ['POST', '/__autosave/discard', null, {}],
            ['POST', '/__autosave/discard', null, { 'X-Autosave-Token': 'b'.repeat(48) }],
        ];
        for (const c of cases) assert.strictEqual((await s.request(...c)).status, 403, c[0] + ' ' + c[1]);
        assert.deepStrictEqual(ls(dir), before, '檔案沒被動到');
        assert.deepStrictEqual(s.fallthrough, []);
    } finally { await s.close(); }
    // 主程序沒有 token（不該發生）時也不能變成「誰都可以」
    const s2 = await serve({ getDir: () => dir, token: '', version: 'v' });
    try { assert.strictEqual((await s2.request('GET', '/__autosave/autosave.sb3', null, { 'X-Autosave-Token': '' })).status, 403); } finally { await s2.close(); }
});

test('端點：檔名白名單，寫不到資料夾外', async () => {
    const root = mkdir(); const dir = path.join(root, 'inner'); fs.mkdirSync(dir);
    const s = await serve({ getDir: () => dir, token: TOKEN, version: '1.6.9' });
    try {
        const names = ['autosave.json', 'crash-log.txt', '../evil.sb3', '..%2Fevil.sb3', '%2e%2e/evil.sb3', '..\\evil.sb3', 'sub/autosave.sb3',
            'autosave.sb3/../../evil.sb3', 'autosave.sb3.bak', 'autosave.sb3.tmp', 'discarded-autosave.sb3', 'Autosave.sb3', 'evil.sb3', '',
            'discard', 'autosave-prev-20261118-090507.sb3'];
        for (const n of names) {
            const r = await s.request('POST', '/__autosave/' + n, zip('evil'), auth);
            assert.strictEqual(r.status, 404, 'POST ' + n);
            assert.strictEqual((await s.request('GET', '/__autosave/' + n, null, auth)).status, 404, 'GET ' + n);
        }
        assert.deepStrictEqual(ls(dir), [], '資料夾內沒有多出檔');
        assert.deepStrictEqual(ls(root), ['inner'], '資料夾外沒有多出檔');
        assert.strictEqual((await s.request('PUT', '/__autosave/autosave.sb3', zip(), auth)).status, 404);
    } finally { await s.close(); }
});

test('端點：POST 作品 → 原子寫入、寫資訊檔（沒有 clean）；再存一次直接蓋過；沒有讀取端點', async () => {
    const dir = mkdir();
    const s = await serve({ getDir: () => dir, token: TOKEN, version: '1.6.9-teaching' });
    try {
        const one = zip('first-version');
        const r1 = await s.request('POST', '/__autosave/autosave.sb3?title=' + encodeURIComponent('示範作品 A 互動版') + '&ml2=0', one, auth);
        assert.strictEqual(r1.status, 200);
        assert.deepStrictEqual(ls(dir), ['autosave.json', 'autosave.sb3']);
        assert.ok(fs.readFileSync(path.join(dir, Store.SB3)).equals(one));
        let meta = Store.readMeta(dir);
        assert.deepStrictEqual(Object.keys(meta).sort(), ['ml2', 'time', 'title', 'version'], '資訊檔只有這四欄');
        assert.strictEqual(meta.title, '示範作品 A 互動版');
        assert.strictEqual(meta.version, '1.6.9-teaching');
        assert.strictEqual(meta.ml2, false);
        assert.ok(!isNaN(Date.parse(meta.time)));

        // 學習資料：內容原樣落地（使用者要能直接用「上傳學習資料」讀），meta.ml2 變 true
        const ml = '{"dataset":{"0":{"shape":[1,2]}},"tensors":[{"0":1,"1":2}]}';
        assert.strictEqual((await s.request('POST', '/__autosave/autosave-ml2.json', ml, auth)).status, 200);
        assert.strictEqual(fs.readFileSync(path.join(dir, Store.ML2), 'utf8'), ml);
        assert.strictEqual(Store.readMeta(dir).ml2, true);
        assert.strictEqual(Store.readMeta(dir).title, '示範作品 A 互動版', '標題不被學習資料蓋掉');

        const two = zip('second-version-longer');
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=B&ml2=1', two, auth)).status, 200);
        assert.ok(fs.readFileSync(path.join(dir, Store.SB3)).equals(two));
        assert.deepStrictEqual(ls(dir), ['autosave-ml2.json', 'autosave.json', 'autosave.sb3'], '沒有 .tmp、沒有 .bak');
        meta = Store.readMeta(dir);
        assert.strictEqual(meta.title, 'B'); assert.strictEqual(meta.ml2, true);

        // 讀取與 discard 端點已不存在
        for (const [m, u] of [['GET', '/__autosave/autosave.sb3'], ['GET', '/__autosave/autosave-ml2.json'], ['HEAD', '/__autosave/autosave.sb3'], ['POST', '/__autosave/discard'], ['GET', '/__autosave/discard']]) {
            assert.strictEqual((await s.request(m, u, null, auth)).status, 404, m + ' ' + u);
        }
        assert.deepStrictEqual(ls(dir), ['autosave-ml2.json', 'autosave.json', 'autosave.sb3'], 'discard 沒有動到檔案');

        // 作品存成 ml2=0：之後資訊檔不再說有學習資料
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=C&ml2=0', zip('3'), auth)).status, 200);
        assert.strictEqual(Store.readMeta(dir).ml2, false);
    } finally { await s.close(); }
});

test('端點：壞內容、空內容、超過上限都不會蓋掉上一份', async () => {
    const dir = mkdir();
    const s = await serve({ getDir: () => dir, token: TOKEN, version: 'v', maxBytes: 1000 });
    try {
        const good = zip('good');
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=A', good, auth)).status, 200);
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=B', 'this is not a zip', auth)).status, 400);
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=B', null, auth)).status, 400);
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=B', zip('x'.repeat(2000)), auth)).status, 413);
        // 沒有 Content-Length（分塊傳輸）也擋得住
        const big = await s.request('POST', '/__autosave/autosave.sb3?title=B', zip('y'.repeat(5000)), Object.assign({ 'Transfer-Encoding': 'chunked' }, auth));
        assert.strictEqual(big.status, 413);
        await new Promise(r => setTimeout(r, 100));
        assert.ok(fs.readFileSync(path.join(dir, Store.SB3)).equals(good), '上一份完好');
        assert.strictEqual(Store.readMeta(dir).title, 'A');
        assert.deepStrictEqual(ls(dir), ['autosave.json', 'autosave.sb3'], '沒有留下 .tmp');
    } finally { await s.close(); }
});

test('端點：資料夾不可用（503）、結束中不收寫入（503）、寫入失敗（500）都不丟例外', async () => {
    const dir = mkdir();
    let closed = false; let useDir = dir;
    const s = await serve({ getDir: () => useDir, token: TOKEN, version: 'v', isClosed: () => closed });
    try {
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=A', zip('a'), auth)).status, 200);
        closed = true;
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=B', zip('b'), auth)).status, 503);
        assert.ok(fs.readFileSync(path.join(dir, Store.SB3)).equals(zip('a')));
        closed = false;

        useDir = null;
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=B', zip(), auth)).status, 503);

        useDir = path.join(dir, 'gone', 'deeper');     // 資料夾中途不見
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=B', zip(), auth)).status, 500);
        useDir = dir;
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=C', zip(), auth)).status, 200, '之後還能正常用');
    } finally { await s.close(); }
});

test('端點：寫入途中結束（isClosed 變 true）→ 不落地、不改 meta', async () => {
    const dir = mkdir();
    let closed = false;
    const s = await serve({ getDir: () => dir, token: TOKEN, version: 'v', isClosed: () => closed });
    try {
        assert.strictEqual((await s.request('POST', '/__autosave/autosave.sb3?title=A', zip('a'), auth)).status, 200);
        const res = await new Promise((resolve, reject) => {
            const req = http.request({ host: '127.0.0.1', port: s.port, path: '/__autosave/autosave.sb3?title=B', method: 'POST', headers: auth }, (r) => {
                r.resume(); r.on('end', () => resolve(r.statusCode));
            });
            req.on('error', reject);
            const body = zip('b');
            req.write(body.subarray(0, 5));
            setTimeout(() => { closed = true; req.end(body.subarray(5)); }, 80);
        });
        {
            assert.strictEqual(res, 503);
            assert.ok(fs.readFileSync(path.join(dir, Store.SB3)).equals(zip('a')), '晚到的自動儲存沒有落地');
            assert.strictEqual(Store.readMeta(dir).title, 'A');
            assert.ok(!fs.existsSync(path.join(dir, Store.SB3 + '.tmp')));
        }
    } finally { await s.close(); }
});
