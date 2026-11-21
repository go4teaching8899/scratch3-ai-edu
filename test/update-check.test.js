'use strict';

// 覆蓋式更新的 I/O 層：掃磁碟上的覆蓋、向更新網址抓 manifest 並下載。
// 用真的暫存資料夾（TEMP 底下）與假的 fetch。
// Run: node --test test/update-check.test.js

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const Overlay = require('../app/update-overlay.js');
const UpdateCheck = require('../update-check.js');

const keys = crypto.generateKeyPairSync('ed25519');
const PUBLIC_PEM = keys.publicKey.export({ type: 'spki', format: 'pem' });
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
const signed = manifest => {
    const sig = crypto.sign(null, Buffer.from(Overlay.canonicalManifestText(manifest)), keys.privateKey).toString('base64');
    return { ...manifest, sig };
};
const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-test-'));
const quiet = { log: () => {} };

function writeOverlay(root, version, body, opts = {}) {
    const dir = path.join(root, version);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'lib.min.js'), body);
    const manifest = signed({
        version, displayVersion: '1.6.0', baseMin: opts.baseMin || '1.6.0',
        files: [{ path: 'lib.min.js', sha256: opts.sha256 || sha(body), size: body.length, url: 'http://x/lib.min.js' }],
    });
    if (opts.breakSig) manifest.sig = 'A'.repeat(86) + '==';
    if (!opts.incomplete) fs.writeFileSync(path.join(dir, 'overlay.json'), JSON.stringify(manifest));
    return dir;
}

test('scanOverlays：沒有資料夾回 null', () => {
    assert.strictEqual(UpdateCheck.scanOverlays({
        overlayRoot: path.join(tmpRoot(), 'none'), baseVersion: '1.6.2', publicKeyPem: PUBLIC_PEM, ...quiet,
    }), null);
});

test('scanOverlays：完整、驗簽過、hash 對的最高版本生效；壞簽章、壞 hash、沒 overlay.json 的跳過', () => {
    const root = tmpRoot();
    writeOverlay(root, '1.6.3', 'three');
    writeOverlay(root, '1.6.4', 'four', { sha256: 'b'.repeat(64) });   // hash 不符
    writeOverlay(root, '1.6.5', 'five', { breakSig: true });            // 簽章壞
    writeOverlay(root, '1.6.6', 'six', { incomplete: true });           // 下載到一半
    const active = UpdateCheck.scanOverlays({ overlayRoot: root, baseVersion: '1.6.2', publicKeyPem: PUBLIC_PEM, ...quiet });
    assert.strictEqual(active.version, '1.6.3');
    assert.strictEqual(active.dir, path.join(root, '1.6.3').replace(/\\/g, '/'));
    assert.strictEqual(Overlay.overlayFilePath('lib.min.js', active), active.dir + '/lib.min.js');
});

test('scanOverlays：內建已經比覆蓋新就不生效', () => {
    const root = tmpRoot();
    writeOverlay(root, '1.6.3', 'three');
    assert.strictEqual(UpdateCheck.scanOverlays({ overlayRoot: root, baseVersion: '1.6.3', publicKeyPem: PUBLIC_PEM, ...quiet }), null);
    assert.strictEqual(UpdateCheck.scanOverlays({ overlayRoot: root, baseVersion: '1.7.0', publicKeyPem: PUBLIC_PEM, ...quiet }), null);
});

// ---- checkForUpdate：假 fetch，真暫存資料夾 ----

function fakeFetch(routes) {
    const calls = [];
    const fetch = (url, opts = {}) => {
        calls.push(url);
        const route = routes[url];
        if (route === 'hang') {
            return new Promise((resolve, reject) => {
                if (opts.signal) opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
            });
        }
        if (route === undefined) return Promise.reject(new TypeError('fetch failed'));
        const body = Buffer.isBuffer(route) ? route : Buffer.from(route);
        return Promise.resolve({
            ok: true, status: 200,
            text: () => Promise.resolve(body.toString('utf8')),
            arrayBuffer: () => Promise.resolve(body.buffer.slice(body.byteOffset, body.byteOffset + body.length)),
        });
    };
    return { fetch, calls };
}

const MANIFEST_URL = 'http://u/manifest.json';
const LIB_URL = 'http://u/files/lib.min.js';
const libBody = Buffer.from('new bundle contents');
const goodManifest = (overrides = {}) => signed({
    version: '1.6.3', displayVersion: '1.6.0', baseMin: '1.6.2',
    files: [{ path: 'lib.min.js', sha256: sha(libBody), size: libBody.length, url: LIB_URL }],
    ...overrides,
});
const run = (routes, extra = {}) => {
    const { fetch, calls } = fakeFetch(routes);
    const overlayRoot = path.join(tmpRoot(), 'Scratch3-AI-Edu-updates');
    return UpdateCheck.checkForUpdate({
        manifestUrl: MANIFEST_URL, baseVersion: '1.6.2', overlayRoot, publicKeyPem: PUBLIC_PEM,
        fetch, manifestTimeoutMs: 50, fileTimeoutMs: 50, ...quiet, ...extra,
    }).then(result => ({ result, calls, overlayRoot }));
};

test('checkForUpdate：manifest 逾時 → timeout，不建資料夾', async () => {
    const t0 = Date.now();
    const { result, overlayRoot } = await run({ [MANIFEST_URL]: 'hang' });
    assert.strictEqual(result.status, 'timeout');
    assert.ok(Date.now() - t0 < 2000);
    assert.strictEqual(fs.existsSync(overlayRoot), false);
});

test('checkForUpdate：連不上 → unreachable', async () => {
    const { result } = await run({});
    assert.strictEqual(result.status, 'unreachable');
});

test('checkForUpdate：簽章壞 → bad-signature，不抓檔', async () => {
    const m = goodManifest(); m.sig = 'A'.repeat(86) + '==';
    const { result, calls } = await run({ [MANIFEST_URL]: JSON.stringify(m), [LIB_URL]: libBody });
    assert.strictEqual(result.status, 'bad-signature');
    assert.deepStrictEqual(calls, [MANIFEST_URL]);
});

test('checkForUpdate：版本不比內建或已安裝的新 → up-to-date，不抓檔', async () => {
    const same = await run({ [MANIFEST_URL]: JSON.stringify(goodManifest({ version: '1.6.2' })) });
    assert.strictEqual(same.result.status, 'up-to-date');
    const installed = await run({ [MANIFEST_URL]: JSON.stringify(goodManifest()) }, { installedVersion: '1.6.3' });
    assert.strictEqual(installed.result.status, 'up-to-date');
    assert.deepStrictEqual(installed.calls, [MANIFEST_URL]);
});

test('checkForUpdate：baseMin 高於內建 → not-applicable', async () => {
    const { result } = await run({ [MANIFEST_URL]: JSON.stringify(goodManifest({ baseMin: '1.6.3' })) });
    assert.strictEqual(result.status, 'not-applicable');
});

test('checkForUpdate：檔案 hash 不符 → hash-mismatch，資料夾清掉、沒有 overlay.json', async () => {
    const { result, overlayRoot } = await run({ [MANIFEST_URL]: JSON.stringify(goodManifest()), [LIB_URL]: Buffer.from('tampered') });
    assert.strictEqual(result.status, 'hash-mismatch');
    assert.strictEqual(fs.existsSync(path.join(overlayRoot, '1.6.3')), false);
});

test('checkForUpdate：資料夾唯讀 → write-failed', async () => {
    const readOnlyFs = { ...fs, mkdirSync: () => { throw Object.assign(new Error('EACCES'), { code: 'EACCES' }); } };
    const { result } = await run({ [MANIFEST_URL]: JSON.stringify(goodManifest()), [LIB_URL]: libBody }, { fs: readOnlyFs });
    assert.strictEqual(result.status, 'write-failed');
});

test('checkForUpdate：成功 → downloaded，overlay.json 最後寫入，scanOverlays 下次啟動會挑到', async () => {
    const { result, overlayRoot } = await run({ [MANIFEST_URL]: JSON.stringify(goodManifest()), [LIB_URL]: libBody });
    assert.strictEqual(result.status, 'downloaded');
    assert.strictEqual(result.version, '1.6.3');
    const dir = path.join(overlayRoot, '1.6.3');
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['lib.min.js', 'overlay.json']);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'lib.min.js'), 'utf8'), libBody.toString());
    const active = UpdateCheck.scanOverlays({ overlayRoot, baseVersion: '1.6.2', publicKeyPem: PUBLIC_PEM, ...quiet });
    assert.strictEqual(active.version, '1.6.3');
});
