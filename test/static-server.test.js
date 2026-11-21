// 1.6.8：main.js 靜態伺服器讀檔（makeStaticHandler）。
// 從 main.js 抽出原始碼，用真的 http 伺服器＋暫存資料夾跑；fs 包一層以便數呼叫次數與注入失敗。
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');

function makeEnv(opts) {
    opts = opts || {};
    const a = SRC.indexOf('const STATIC_MIME = {'); const b = SRC.indexOf('function startStaticServer(', a);
    assert.ok(a > 0 && b > a, '找得到 makeStaticHandler 區塊');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'static-test-'));
    const root = path.join(dir, 'app'); const ext = path.join(dir, 'user-models'); const upd = path.join(dir, 'updates');
    for (const d of [root, ext, upd, path.join(root, 'sub'), path.join(root, 'empty'), path.join(root, 'user-models', 'm'), path.join(ext, 'm')]) fs.mkdirSync(d, { recursive: true });
    const put = (base, rel, data) => fs.writeFileSync(path.join(base, rel), data);
    put(root, 'index.html', '<html>root</html>');
    put(root, 'lib.min.js', 'var bundled=1;');
    put(root, 'a.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    put(root, 'pic.svg', '<svg/>');
    put(root, 'model.wasm', 'wasm');
    put(root, 'data.bin', 'bin');
    put(root, 'sub/index.html', '<html>sub</html>');
    put(root, 'user-models/m/model.json', '{"from":"bundled"}');
    put(root, 'user-models/m/only-bundled.json', '{"only":"bundled"}');
    put(ext, 'm/model.json', '{"from":"external"}');
    put(upd, 'lib.min.js', 'var overlay=1;');
    put(dir, 'secret.txt', 'secret');

    const calls = { readFile: [], createReadStream: [] };
    const fakeFs = Object.assign({}, fs, {
        readFile(p, cb) {
            calls.readFile.push(p);
            if (opts.readFileError) { const e = new Error(opts.readFileError + ': no such file or directory, open \'D:\\RESTORE\\TEMP\\x.tmp.png\''); e.code = opts.readFileError; return setImmediate(cb, e); }
            return fs.readFile(p, cb);
        },
        createReadStream(p) {
            calls.createReadStream.push(p);
            if (opts.streamThrows) throw new Error('boom');
            return fs.createReadStream(opts.streamMissing ? p + '.gone' : p);
        },
    });
    const overlay = { overlayFilePath(rel, active) {
        if (active && rel === 'lib.min.js') return path.join(upd, 'lib.min.js');
        return null;
    } };
    const warns = [];
    const make = new Function('fs', 'path', 'Overlay', 'console', SRC.slice(a, b) + '\nreturn makeStaticHandler;')(fakeFs, path, overlay, { warn: (...x) => warns.push(x.join(' ')), log() {} });
    const server = http.createServer(make(root, opts.external === false ? null : ext, opts.overlay ? { version: '9' } : null));
    const listening = new Promise(r => server.listen(0, '127.0.0.1', r));
    const get = async (p) => {
        await listening;
        return new Promise((resolve, reject) => {
            http.get({ host: '127.0.0.1', port: server.address().port, path: p }, res => {
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
            }).on('error', reject);
        });
    };
    const close = () => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); };
    return { get, close, calls, warns, root, ext, upd };
}

// 測試期間任何未捕捉例外都算失敗（這正是現場的症狀）
const uncaught = [];
process.on('uncaughtException', e => uncaught.push(e));

test('內建檔：200、Content-Type、no-cache、CORS、內容正確；用 readFile、不開串流（不經 TEMP）', async () => {
    const e = makeEnv();
    try {
        const cases = [['/a.png', 'image/png'], ['/pic.svg', 'image/svg+xml'], ['/lib.min.js', 'application/javascript; charset=utf-8'],
            ['/model.wasm', 'application/wasm'], ['/index.html', 'text/html; charset=utf-8'], ['/data.bin', 'application/octet-stream']];
        for (const [p, type] of cases) {
            const r = await e.get(p);
            assert.strictEqual(r.status, 200, p);
            assert.strictEqual(r.headers['content-type'], type, p);
            assert.strictEqual(r.headers['cache-control'], 'no-cache', p);
            assert.strictEqual(r.headers['access-control-allow-origin'], '*', p);
        }
        assert.strictEqual((await e.get('/lib.min.js')).body, 'var bundled=1;');
        assert.strictEqual(e.calls.createReadStream.length, 0, '內建檔不可以用 createReadStream（asar 會複製到 TEMP）');
        assert.strictEqual(e.calls.readFile.length, cases.length + 1);
    } finally { e.close(); }
});

test('路徑規則不變：/ 與目錄 → index.html、去掉 query、找不到 404、路徑穿越拿不到根目錄外的檔、壞網址 400', async () => {
    const e = makeEnv();
    try {
        assert.strictEqual((await e.get('/')).body, '<html>root</html>');
        assert.strictEqual((await e.get('/sub/')).body, '<html>sub</html>');
        assert.strictEqual((await e.get('/sub')).headers['content-type'], 'text/html; charset=utf-8');
        const q = await e.get('/lib.min.js?tfjs-format=file&x=1');
        assert.deepStrictEqual([q.status, q.body], [200, 'var bundled=1;']);
        assert.strictEqual((await e.get('/nope.png')).status, 404);
        assert.strictEqual((await e.get('/empty/')).status, 404, '目錄裡沒有 index.html：404（舊版先回 200 再炸）');
        for (const p of ['/../secret.txt', '/..%5Csecret.txt', '/sub/../../secret.txt']) {
            const r = await e.get(p);
            assert.ok(r.status === 403 || r.status === 404, p + ' → ' + r.status);
            assert.notStrictEqual(r.body, 'secret', p);
        }
        assert.strictEqual((await e.get('/%E0%A4%A')).status, 400, 'decodeURI 失敗不可以丟例外');
        assert.strictEqual((await e.get('/a.png')).status, 200, '之後伺服器照常服務');
    } finally { e.close(); }
});

test('內建檔讀失敗（TEMP 壞掉時的 ENOENT、其他 I/O 錯誤）：回 404／500，不先送 200，不丟未捕捉例外', async () => {
    for (const [code, status] of [['ENOENT', 404], ['EIO', 500]]) {
        const e = makeEnv({ readFileError: code });
        try {
            const r = await e.get('/a.png');
            assert.strictEqual(r.status, status, code);
            assert.strictEqual(r.headers['content-type'], undefined, '失敗回應不帶 200 的標頭');
            assert.strictEqual((await e.get('/pic.svg')).status, status, '伺服器還活著');
            assert.strictEqual(e.warns.length, code === 'EIO' ? 2 : 0);
        } finally { e.close(); }
    }
    assert.deepStrictEqual(uncaught, []);
});

test('更新覆蓋：清單內的檔優先從更新資料夾讀（串流）；沒有生效覆蓋就讀內建', async () => {
    let e = makeEnv({ overlay: true });
    try {
        const r = await e.get('/lib.min.js');
        assert.deepStrictEqual([r.status, r.body, r.headers['content-type'], r.headers['cache-control'], r.headers['access-control-allow-origin']],
            [200, 'var overlay=1;', 'application/javascript; charset=utf-8', 'no-cache', '*']);
        assert.deepStrictEqual(e.calls.createReadStream, [path.join(e.upd, 'lib.min.js')]);
        assert.strictEqual(e.calls.readFile.length, 0, '磁碟上的大檔不整個讀進記憶體');
        assert.strictEqual((await e.get('/a.png')).status, 200, '清單外的檔照舊讀內建');
    } finally { e.close(); }
    e = makeEnv();
    try { assert.strictEqual((await e.get('/lib.min.js')).body, 'var bundled=1;'); } finally { e.close(); }
});

test('user-models：exe 旁沒有的檔退回內建範例；exe 旁有的檔優先（Windows 上這條比對目前不會成立，見註解）', async () => {
    const e = makeEnv();
    try {
        const fb = await e.get('/user-models/m/only-bundled.json');
        assert.deepStrictEqual([fb.status, fb.body, fb.headers['content-type']], [200, '{"only":"bundled"}', 'application/json; charset=utf-8']);
        const r = await e.get('/user-models/m/model.json');
        assert.strictEqual(r.status, 200);
        // 既有行為（1.6.8 沒動）：safePath 經 path.normalize 後在 Windows 是反斜線，
        // startsWith('user-models/') 不成立，所以 Windows 上一律讀內建。這裡只鎖住「不比原本差」。
        if (process.platform === 'win32') {
            assert.strictEqual(r.body, '{"from":"bundled"}');
            assert.strictEqual(e.calls.createReadStream.length, 0);
        } else {
            assert.strictEqual(r.body, '{"from":"external"}');
            assert.deepStrictEqual(e.calls.createReadStream, [path.join(e.ext, 'm', 'model.json')]);
        }
    } finally { e.close(); }
});

test('串流讀失敗（檔案剛好被刪、開檔丟例外）：回應未送出 → 404／500，不丟未捕捉例外', async () => {
    let e = makeEnv({ overlay: true, streamMissing: true });
    try {
        const r = await e.get('/lib.min.js');
        assert.strictEqual(r.status, 404);
        assert.strictEqual(r.headers['content-type'], undefined);
        assert.strictEqual((await e.get('/a.png')).status, 200);
    } finally { e.close(); }
    e = makeEnv({ overlay: true, streamThrows: true });
    try { assert.strictEqual((await e.get('/lib.min.js')).status, 500); } finally { e.close(); }
    await new Promise(r => setTimeout(r, 50));
    assert.deepStrictEqual(uncaught, []);
});

test('main.js：伺服器只在 makeStaticHandler 讀檔；createReadStream 只剩一處且接了 error', () => {
    assert.strictEqual(SRC.split('fs.createReadStream(').length - 1, 1);
    assert.strictEqual(SRC.split("stream.on('error', readFailed)").length - 1, 1);
    assert.ok(!/createReadStream\([^)]*\)\.pipe\(/.test(SRC), '不可以再有沒接 error 的 createReadStream().pipe()');
    // 1.6.9：前面多掛 /__autosave/ 端點（autosave-store.js），其餘請求仍交給 makeStaticHandler
    assert.strictEqual(SRC.split('const staticHandler = makeStaticHandler(rootDir, externalUserModels, activeOverlay);').length - 1, 1);
    assert.strictEqual(SRC.split('if (autosaveHandler(req, res)) return;\n            staticHandler(req, res);').length - 1, 1);
    assert.strictEqual(SRC.split('http.createServer(').length - 1, 1);
});
