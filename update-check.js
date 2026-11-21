'use strict';

// 覆蓋式更新（2026-10-21）：主程序的 I/O 層。判斷全部交給 app/update-overlay.js，
// 這裡只讀寫磁碟與抓網址。fs 與 fetch 可注入，node --test 不用真的連網。
//
// 磁碟配置（exe 旁，與 user-models 同慣例）：
//   Scratch3-AI-Edu-updates\<版本>\overlay.json   ← 驗過簽的 manifest，最後才寫＝「完整」標記
//   Scratch3-AI-Edu-updates\<版本>\lib.min.js …   ← manifest 列的檔
const crypto = require('node:crypto');
const path = require('node:path');
const Overlay = require('./app/update-overlay.js');

const OVERLAY_DIRNAME = 'Scratch3-AI-Edu-updates';
const MARKER = 'overlay.json';

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const toPosix = p => p.replace(/\\/g, '/');

function hashesMatch(dir, files, fs) {
    return files.every(f => {
        try {
            const buf = fs.readFileSync(path.join(dir, f.path));
            return buf.length === f.size && sha256(buf) === f.sha256;
        } catch (e) {
            return false;
        }
    });
}

// 啟動時掃一次：每個子資料夾讀 overlay.json → 解析 → 驗簽 → 重算每個檔的 sha256，
// 再交給 pickActiveOverlay 挑生效的。任何壞掉的覆蓋只記 log，不影響啟動。
function scanOverlays({ overlayRoot, baseVersion, publicKeyPem, fs = require('node:fs'), log = console.log }) {
    let names;
    try { names = fs.readdirSync(overlayRoot); } catch (e) { return null; }
    const candidates = names.map(name => {
        const dir = path.join(overlayRoot, name);
        let manifest = null;
        try { manifest = Overlay.parseManifest(fs.readFileSync(path.join(dir, MARKER), 'utf8')); } catch (e) { return null; }
        if (!manifest) { log(`[update] ${name}：overlay.json 不合法，略過`); return null; }
        if (!Overlay.verifyManifestSignature(manifest, publicKeyPem)) { log(`[update] ${name}：簽章不符，略過`); return null; }
        const hashesOk = hashesMatch(dir, manifest.files, fs);
        if (!hashesOk) log(`[update] ${name}：檔案雜湊不符，略過`);
        return { ...manifest, dir: toPosix(dir), hashesOk };
    });
    const active = Overlay.pickActiveOverlay(candidates, baseVersion);
    if (active) log(`[update] 套用覆蓋 ${active.version}（內建 ${baseVersion}）：${active.dir}`);
    return active;
}

// fetch 加逾時：學校網路常常是「有線但出不去」，不能讓啟動等在這裡。
async function fetchWithTimeout(fetch, url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res;
    } finally {
        clearTimeout(timer);
    }
}

const isTimeout = e => e && e.name === 'AbortError';

async function fetchManifest({ manifestUrl, fetch, manifestTimeoutMs, publicKeyPem, log }) {
    let text;
    try {
        text = await (await fetchWithTimeout(fetch, manifestUrl, manifestTimeoutMs)).text();
    } catch (e) {
        const status = isTimeout(e) ? 'timeout' : 'unreachable';
        log(`[update] 連不上更新網址（${status}）：${e && e.message}`);
        return { status };
    }
    const manifest = Overlay.parseManifest(text);
    if (!manifest) { log('[update] manifest 不合法，略過'); return { status: 'bad-manifest' }; }
    if (!Overlay.verifyManifestSignature(manifest, publicKeyPem)) {
        log('[update] manifest 簽章不符，略過');
        return { status: 'bad-signature' };
    }
    return { status: 'ok', manifest };
}

// 逐檔下載到 <path>.partial，hash 與大小對了才改名；任何一個失敗就整個資料夾清掉，
// 下次啟動重來。overlay.json 最後寫（先寫 .tmp 再改名），掃描端只認有它的資料夾。
async function downloadOverlay({ manifest, dir, fetch, fileTimeoutMs, fs, log }) {
    try {
        fs.mkdirSync(dir, { recursive: true });
    } catch (e) {
        log(`[update] 更新資料夾無法建立（${e.code || e.message}），略過`);
        return { status: 'write-failed' };
    }
    try {
        for (const file of manifest.files) {
            const buf = Buffer.from(await (await fetchWithTimeout(fetch, file.url, fileTimeoutMs)).arrayBuffer());
            if (buf.length !== file.size || sha256(buf) !== file.sha256) {
                log(`[update] ${file.path} 雜湊或大小不符，放棄這次更新`);
                fs.rmSync(dir, { recursive: true, force: true });
                return { status: 'hash-mismatch' };
            }
            const target = path.join(dir, file.path);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target + '.partial', buf);
            fs.renameSync(target + '.partial', target);
        }
        const marker = path.join(dir, MARKER);
        fs.writeFileSync(marker + '.tmp', JSON.stringify(manifest));
        fs.renameSync(marker + '.tmp', marker);
        return { status: 'downloaded', version: manifest.version };
    } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });
        const status = isTimeout(e) ? 'timeout' : (e && e.code ? 'write-failed' : 'unreachable');
        log(`[update] 下載失敗（${status}）：${e && e.message}`);
        return { status };
    }
}

// 視窗開好之後在背景呼叫。回 { status, version? }；呼叫端只拿來記 log 與 F2 註記。
async function checkForUpdate(options) {
    const {
        manifestUrl, baseVersion, installedVersion = null, overlayRoot, publicKeyPem,
        fetch = globalThis.fetch, fs = require('node:fs'), log = console.log,
        manifestTimeoutMs = 3000, fileTimeoutMs = 120000,
    } = options;
    const fetched = await fetchManifest({ manifestUrl, fetch, manifestTimeoutMs, publicKeyPem, log });
    if (fetched.status !== 'ok') return fetched;
    const { manifest } = fetched;
    const newest = installedVersion && Overlay.compareVersion(installedVersion, baseVersion) > 0
        ? installedVersion : baseVersion;
    if (Overlay.compareVersion(manifest.version, newest) <= 0) {
        log(`[update] 已是最新（網址 ${manifest.version}，本機 ${newest}）`);
        return { status: 'up-to-date' };
    }
    if (Overlay.compareVersion(manifest.baseMin, baseVersion) > 0) {
        log(`[update] ${manifest.version} 需要內建 ${manifest.baseMin} 以上，本機 ${baseVersion}，略過`);
        return { status: 'not-applicable' };
    }
    log(`[update] 開始下載 ${manifest.version}（${manifest.files.length} 個檔）`);
    const result = await downloadOverlay({
        manifest, dir: path.join(overlayRoot, manifest.version), fetch, fileTimeoutMs, fs, log,
    });
    if (result.status === 'downloaded') log(`[update] ${manifest.version} 下載完成，下次啟動生效`);
    return result;
}

module.exports = { scanOverlays, checkForUpdate, OVERLAY_DIRNAME, MARKER, sha256 };
