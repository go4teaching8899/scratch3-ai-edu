'use strict';

// 覆蓋式更新（2026-10-21）：純邏輯層，不碰網路、檔案或 electron。
// 主程序的 update-check.js 負責 I/O，這裡只做判斷，讓 node --test 直接驗。
//
// 名詞：
//   manifest  ＝ 放在更新網址上的 JSON，列出一個版本要覆蓋的檔案與雜湊，附 Ed25519 簽章。
//   overlay   ＝ 下載到 exe 旁 Scratch3-AI-Edu-updates\<版本>\ 的那一份，overlay.json 即驗過簽的 manifest。

const crypto = require('node:crypto');

// 更新 manifest 的簽章公鑰（2026-10-21 產生；私鑰不在倉庫裡）。
// 換金鑰＝換這一段＋發新 exe，舊 exe 不會再接受新私鑰簽的更新。
const UPDATE_PUBLIC_KEY_PEM = [
    '-----BEGIN PUBLIC KEY-----',
    'MCowBQYDK2VwAyEAYV6AQyNNwYjLXLuu3t7Ng4jDaYT61QZYAi5O49r8l/Q=',
    '-----END PUBLIC KEY-----',
].join('\n');

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;

// 三段 semver 比大小；尾綴（-teaching、-beta）不參與比較，displayVersion 那類
// 「1.6.0-teaching」才不會被當成比 1.6.0 舊。
function compareVersion(a, b) {
    const pa = parseSemver(a);
    const pb = parseSemver(b);
    if (!pa || !pb) throw new TypeError(`不是 semver：${!pa ? a : b}`);
    for (let i = 0; i < 3; i++) {
        if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
}

function parseSemver(text) {
    const m = SEMVER.exec(String(text));
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// 只接受相對於 app/ 的單純路徑：不得有 ..、開頭斜線、磁碟代號或反斜線。
function isSafeRelativePath(p) {
    if (typeof p !== 'string' || !p || p.length > 200) return false;
    if (/^[\\/]|^[a-zA-Z]:|\\|\0/.test(p)) return false;
    return p.split('/').every(seg => seg && seg !== '.' && seg !== '..');
}

function parseFileEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const { path, sha256, size, url } = entry;
    if (!isSafeRelativePath(path)) return null;
    if (typeof sha256 !== 'string' || !SHA256_HEX.test(sha256)) return null;
    if (!Number.isInteger(size) || size < 0) return null;
    if (typeof url !== 'string' || !url) return null;
    return { path, sha256, size, url };
}

// 壞 JSON、缺欄位、非 semver、不安全路徑一律回 null：呼叫端只要判 null 就略過這份更新。
function parseManifest(text) {
    let raw;
    try { raw = JSON.parse(text); } catch (e) { return null; }
    if (!raw || typeof raw !== 'object') return null;
    if (!parseSemver(raw.version)) return null;
    if (raw.baseMin !== undefined && !parseSemver(raw.baseMin)) return null;
    if (raw.displayVersion !== undefined && typeof raw.displayVersion !== 'string') return null;
    if (typeof raw.sig !== 'string' || !raw.sig) return null;
    if (!Array.isArray(raw.files) || raw.files.length === 0) return null;
    const files = raw.files.map(parseFileEntry);
    if (files.includes(null)) return null;
    return {
        version: raw.version,
        displayVersion: raw.displayVersion || raw.version,
        baseMin: raw.baseMin || '0.0.0',
        files,
        sig: raw.sig,
    };
}

// 簽章涵蓋的文字：去掉 sig、物件鍵依字母排序、不含空白。簽章端（tools/make-manifest.js）
// 與驗證端都用這一個函式，manifest 檔本身怎麼排版都不影響。
function canonicalManifestText(manifest) {
    const sortKeys = value => {
        if (Array.isArray(value)) return value.map(sortKeys);
        if (value && typeof value === 'object') {
            return Object.keys(value).sort().reduce((acc, key) => {
                if (key !== 'sig') acc[key] = sortKeys(value[key]);
                return acc;
            }, {});
        }
        return value;
    };
    return JSON.stringify(sortKeys(manifest));
}

// Ed25519 驗簽。任何例外（壞 base64、壞金鑰）都當作「沒過」，呼叫端不用 try/catch。
function verifyManifestSignature(manifest, publicKeyPem) {
    try {
        const sig = Buffer.from(String(manifest.sig), 'base64');
        if (sig.length !== 64) return false;
        return crypto.verify(null, Buffer.from(canonicalManifestText(manifest)), publicKeyPem, sig);
    } catch (e) {
        return false;
    }
}

// 候選＝磁碟上每個 overlay.json 讀出來的 manifest，外加 dir（資料夾）與 hashesOk
// （I/O 層重算過每個檔的 sha256）。生效的是：比內建新、內建版本達 baseMin、hash 全對，
// 之中版本最高的那一個；壞的直接跳過，退而取次高。
function pickActiveOverlay(candidates, baseVersion) {
    return candidates
        .filter(c => c && c.hashesOk)
        .filter(c => compareVersion(c.version, baseVersion) > 0)
        .filter(c => compareVersion(c.baseMin || '0.0.0', baseVersion) <= 0)
        .sort((a, b) => compareVersion(b.version, a.version))[0] || null;
}

// 靜態伺服器收到 /<requestPath> 時問：這個檔要不要改從覆蓋資料夾讀？
// 只有 overlay.files 清單內的路徑會回覆蓋路徑，其餘回 null 照舊走 asar。
function overlayFilePath(requestPath, overlay) {
    if (!overlay || !isSafeRelativePath(requestPath)) return null;
    const listed = overlay.files.some(f => f.path === requestPath);
    return listed ? `${overlay.dir}/${requestPath}` : null;
}

module.exports = {
    compareVersion, parseManifest, isSafeRelativePath,
    canonicalManifestText, verifyManifestSignature,
    pickActiveOverlay, overlayFilePath, UPDATE_PUBLIC_KEY_PEM,
};
