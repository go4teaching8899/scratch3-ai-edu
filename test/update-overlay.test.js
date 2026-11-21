'use strict';

// 覆蓋式更新的純邏輯：版本比較、manifest 解析與驗簽、挑選生效覆蓋、路徑守門。
// Run: node --test test/update-overlay.test.js

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');

const Overlay = require('../app/update-overlay.js');

test('compareVersion：三段 semver，忽略 -teaching 這類尾綴', () => {
    assert.strictEqual(Overlay.compareVersion('1.6.3', '1.6.2'), 1);
    assert.strictEqual(Overlay.compareVersion('1.6.2', '1.6.2'), 0);
    assert.strictEqual(Overlay.compareVersion('1.6.10', '1.6.9'), 1);
    assert.strictEqual(Overlay.compareVersion('1.6.2-teaching', '1.6.2'), 0);
    assert.strictEqual(Overlay.compareVersion('1.4.7-beta', '1.6.0'), -1);
});

test('parseManifest：合法 manifest 回正規化物件', () => {
    const m = Overlay.parseManifest(JSON.stringify({
        version: '1.6.3', displayVersion: '1.6.0', baseMin: '1.6.2',
        files: [{ path: 'lib.min.js', sha256: 'a'.repeat(64), size: 10, url: 'http://x/lib.min.js' }],
        sig: 'AAAA',
    }));
    assert.strictEqual(m.version, '1.6.3');
    assert.strictEqual(m.files.length, 1);
    assert.strictEqual(m.files[0].path, 'lib.min.js');
});

test('parseManifest：缺欄位、非 semver、壞 JSON 都回 null', () => {
    assert.strictEqual(Overlay.parseManifest('not json'), null);
    assert.strictEqual(Overlay.parseManifest(JSON.stringify({ version: 'new1.0.1', files: [], sig: 'x' })), null);
    assert.strictEqual(Overlay.parseManifest(JSON.stringify({ version: '1.6.3', sig: 'x' })), null);
    assert.strictEqual(Overlay.parseManifest(JSON.stringify({
        version: '1.6.3', files: [{ path: 'lib.min.js' }], sig: 'x',
    })), null, 'file 缺 sha256 要拒絕');
    assert.strictEqual(Overlay.parseManifest(JSON.stringify({
        version: '1.6.3', files: [{ path: '../main.js', sha256: 'a'.repeat(64), size: 1, url: 'u' }], sig: 'x',
    })), null, '路徑跳出 app/ 要拒絕');
});

test('canonicalManifestText：去掉 sig、鍵排序、無空白，與簽章端一致', () => {
    const a = Overlay.canonicalManifestText({ version: '1.6.3', files: [{ path: 'x', sha256: 'y' }], sig: 'zzz' });
    const b = Overlay.canonicalManifestText({ files: [{ sha256: 'y', path: 'x' }], version: '1.6.3' });
    assert.strictEqual(a, b);
    assert.ok(!a.includes('sig'));
    assert.ok(!a.includes(' '));
});

test('verifyManifestSignature：真簽章過、改內容或換金鑰不過', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const other = crypto.generateKeyPairSync('ed25519');
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
    const manifest = { version: '1.6.3', files: [{ path: 'lib.min.js', sha256: 'a'.repeat(64), size: 1, url: 'u' }] };
    const sig = crypto.sign(null, Buffer.from(Overlay.canonicalManifestText(manifest)), privateKey).toString('base64');
    assert.strictEqual(Overlay.verifyManifestSignature({ ...manifest, sig }, publicPem), true);
    assert.strictEqual(Overlay.verifyManifestSignature({ ...manifest, version: '1.6.4', sig }, publicPem), false);
    assert.strictEqual(Overlay.verifyManifestSignature({ ...manifest, sig },
        other.publicKey.export({ type: 'spki', format: 'pem' })), false);
    assert.strictEqual(Overlay.verifyManifestSignature({ ...manifest, sig: '!!notbase64' }, publicPem), false);
});

const candidate = (version, extra) => Object.assign({
    version, displayVersion: '1.6.0', baseMin: '1.6.0', dir: `U/${version}`,
    files: [{ path: 'lib.min.js', sha256: 'a'.repeat(64), size: 1, url: 'u' }],
    hashesOk: true,
}, extra);

test('pickActiveOverlay：多個候選取最高、不高於內建不取、baseMin 高於內建不取、hash 不符不取', () => {
    assert.strictEqual(Overlay.pickActiveOverlay([], '1.6.2'), null);
    assert.strictEqual(Overlay.pickActiveOverlay([candidate('1.6.3'), candidate('1.6.5'), candidate('1.6.4')], '1.6.2').version, '1.6.5');
    assert.strictEqual(Overlay.pickActiveOverlay([candidate('1.6.2'), candidate('1.6.1')], '1.6.2'), null, '不比內建新');
    assert.strictEqual(Overlay.pickActiveOverlay([candidate('1.6.3', { baseMin: '1.6.3' })], '1.6.2'), null, 'baseMin 太高');
    assert.strictEqual(Overlay.pickActiveOverlay([candidate('1.6.5', { hashesOk: false }), candidate('1.6.3')], '1.6.2').version, '1.6.3', '壞的跳過、退而取次高');
});

test('overlayFilePath：清單內的檔回覆蓋路徑，清單外、跳脫路徑回 null', () => {
    const overlay = candidate('1.6.3', { dir: 'D:/x/Scratch3-AI-Edu-updates/1.6.3' });
    assert.strictEqual(Overlay.overlayFilePath('lib.min.js', overlay), 'D:/x/Scratch3-AI-Edu-updates/1.6.3/lib.min.js');
    assert.strictEqual(Overlay.overlayFilePath('index.html', overlay), null);
    assert.strictEqual(Overlay.overlayFilePath('../1.6.3/lib.min.js', overlay), null);
    assert.strictEqual(Overlay.overlayFilePath('', overlay), null);
    assert.strictEqual(Overlay.overlayFilePath('..\\lib.min.js', overlay), null, '反斜線路徑');
    assert.strictEqual(Overlay.isSafeRelativePath('C:/x'), false);
    assert.strictEqual(Overlay.overlayFilePath('lib.min.js', null), null);
});
