/*
 * autosave-store.js — 1.6.9 自動儲存的磁碟端（主程序用；不依賴 electron，可單元測試）。
 *
 * 資料夾：<exe 所在資料夾>\Scratch3-AI-Edu-autosave\<電腦名稱>\ ，不能寫就退回暫存資料夾下同名位置。
 * 檔案（都可以直接用程式開：sb3 用「檔案 → 從你的電腦挑選」，學習資料用 ML2Scratch「上傳學習資料」）：
 *   autosave.sb3        作品（頁面 POST 進來，串流寫 .tmp 再 rename）
 *   autosave-ml2.json   ML2Scratch 學習資料（同上；有學習資料才有，格式與手動下載的相同）
 *   autosave.json       資訊檔：標題、時間、版號、ml2（學習資料檔是否屬於這份作品）
 *   autosave-prev-YYYYMMDD-HHMMSS.sb3／-ml2.json／.json
 *                       程式每次啟動時把上一次留下的三個檔改名保留（剛改名的這一組＋最多 2 組更舊的），新的自動儲存不會蓋掉它；
 *                       同一個時間已有舊組時檔名多一個序號（autosave-prev-YYYYMMDD-HHMMSS-2.*）
 *   crash-log.txt       當掉紀錄（一行一筆，只附加）
 *
 * 程式不會主動提示或載入這些檔；要用由使用者自己開。
 * 原則：任何一步失敗都只回傳失敗（或 HTTP 4xx／5xx），不丟例外。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { CRASH_LOG, appendCrashLog } = require('./crash-log.js');

const DIRNAME = 'Scratch3-AI-Edu-autosave';
const SB3 = 'autosave.sb3';
const ML2 = 'autosave-ml2.json';
const META = 'autosave.json';
const ALLOWED_FILES = [SB3, ML2];          // 頁面能寫的只有這兩個
const PREV_PREFIX = 'autosave-prev-';
const PREV_KEEP = 3;
const URL_PREFIX = '/__autosave/';
const TOKEN_HEADER = 'x-autosave-token';
const MAX_BYTES = 300 * 1024 * 1024;

// 電腦名稱當資料夾名：只留安全字元（網路共用資料夾上各機不互蓋）
function safeMachineName(name) {
    const s = String(name || '').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '').slice(0, 63);
    return s || 'PC';
}

function canWrite(dir) {
    try {
        fs.mkdirSync(dir, { recursive: true });
        const probe = path.join(dir, '.write-test-' + process.pid);
        fs.writeFileSync(probe, 'x');
        fs.unlinkSync(probe);
        return true;
    } catch (e) { return false; }
}

// 決定自動儲存資料夾。preferred（測試用覆寫）＞ baseDir\DIRNAME\<電腦名稱> ＞ tmpDir\DIRNAME\<電腦名稱>。
// 都不能寫回傳 null（自動儲存整個停用）。
function resolveDir(opts) {
    const host = safeMachineName(opts.hostname);
    const first = opts.preferred || (opts.baseDir ? path.join(opts.baseDir, DIRNAME, host) : null);
    if (first && canWrite(first)) return { dir: first, fallback: false };
    const second = opts.tmpDir ? path.join(opts.tmpDir, DIRNAME, host) : null;
    if (second && second !== first && canWrite(second)) return { dir: second, fallback: true };
    return null;
}

function isAllowedFile(name) { return ALLOWED_FILES.indexOf(name) >= 0; }

function tokenOk(given, expected) {
    return typeof expected === 'string' && expected.length >= 16 &&
        typeof given === 'string' && given === expected;
}

function rmQuiet(file) { try { fs.unlinkSync(file); } catch (e) { /* 沒有就算了 */ } }

// tmp → 正式檔（rename 蓋過去；被中斷時留下的是舊的正式檔或新的正式檔，不會是半個檔）
function promote(dir, name) {
    const file = path.join(dir, name);
    fs.renameSync(file + '.tmp', file);
}

function writeFileAtomic(dir, name, data) {
    try {
        fs.writeFileSync(path.join(dir, name + '.tmp'), data);
        promote(dir, name);
        return true;
    } catch (e) { return false; }
}

// 完整的 zip：PK 開頭，結尾 64KB 內有 End Of Central Directory（PK 05 06）。只讀頭尾，不讀整個檔。
function isZipFile(file) {
    let fd = null;
    try {
        fd = fs.openSync(file, 'r');
        const size = fs.fstatSync(fd).size;
        if (size < 22) return false;
        const head = Buffer.alloc(4);
        fs.readSync(fd, head, 0, 4, 0);
        if (head[0] !== 0x50 || head[1] !== 0x4b) return false;
        const tailLen = Math.min(size, 65557);
        const tail = Buffer.alloc(tailLen);
        fs.readSync(fd, tail, 0, tailLen, size - tailLen);
        return tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) >= 0;
    } catch (e) { return false; } finally {
        if (fd !== null) { try { fs.closeSync(fd); } catch (e) { /* ignore */ } }
    }
}

function readJson(file) {
    try {
        const o = JSON.parse(fs.readFileSync(file, 'utf8'));
        return o && typeof o === 'object' && !Array.isArray(o) ? o : null;
    } catch (e) { return null; }
}

function readMeta(dir) { return readJson(path.join(dir, META)); }

function writeMeta(dir, meta) {
    return writeFileAtomic(dir, META, JSON.stringify(meta, null, 2));
}

function stamp(ms) {
    const d = new Date(ms);
    const two = n => (n < 10 ? '0' : '') + n;
    return '' + d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
}

/*
 * 程式啟動時呼叫一次（頁面重新整理不呼叫）：資料夾裡上一次留下的 autosave.sb3／autosave-ml2.json／autosave.json
 * 改名成 autosave-prev-<時間>.sb3／-ml2.json／.json（時間取檔案的修改時間，三個檔用同一個，以作品檔為準），
 * 這樣使用者當掉後重開、還沒去開檔之前，新的自動儲存不會把它蓋掉。
 * 同一個時間已經有舊組時不覆蓋，改用 autosave-prev-<時間>-<現有最大序號＋1> 當這一組的名字（不回填空缺）。
 * 保留：這次剛改名出來的這一組一定留（電腦時鐘倒退、時間比舊組還早也一樣），其餘舊組照時間新到舊最多再留 keep-1 組
 * （有檔改名失敗、這組殘缺時不占名額，舊組留 keep 組）；
 * 這次沒有東西可改名時，舊組最多留 keep 組。寫到一半留下的 .tmp 一併清掉。
 * 回傳 { rotated: 改名的檔數, removed: 刪掉的舊檔數 }。
 */
const PREV_SUFFIXES = ['.sb3', '-ml2.json', '.json'];
const PREV_RE = /^autosave-prev-(\d{8}-\d{6})(?:-(\d{1,4}))?(\.sb3|-ml2\.json|\.json)$/;
const PREV_SEQ_MAX = 9999;

// 組的識別字：<時間> 或 <時間>-<序號>
function prevGroupOf(file) {
    const m = PREV_RE.exec(file);
    return m ? { id: m[1] + (m[2] ? '-' + m[2] : ''), stamp: m[1], seq: m[2] ? Number(m[2]) : 1 } : null;
}

// 同一個時間的組取「現有最大序號＋1」（有空缺也不回填，序號大＝後改名＝較新）；序號用完回傳 null（這次不改名）
function freePrevId(dir, base) {
    let max = 0;
    for (const f of fs.readdirSync(dir)) { const g = prevGroupOf(f); if (g && g.stamp === base) max = Math.max(max, g.seq); }
    if (max >= PREV_SEQ_MAX) return null;
    return max === 0 ? base : base + '-' + (max + 1);
}

function rotateOnStartup(dir, keep) {
    const result = { rotated: 0, removed: 0 };
    try {
        const n = keep > 0 ? keep : PREV_KEEP;
        for (const name of [SB3, ML2, META]) rmQuiet(path.join(dir, name + '.tmp'));
        let when = null;
        for (const name of [SB3, ML2, META]) {
            try { when = fs.statSync(path.join(dir, name)).mtimeMs; break; } catch (e) { /* 沒有這個檔 */ }
        }
        let fresh = null;       // 這次剛改名出來的那一組
        let partial = false;    // 有檔改名失敗：這組殘缺，照留但不占名額
        if (when !== null) {
            const id = freePrevId(dir, stamp(when));
            const sources = [SB3, ML2, META];
            for (let i = 0; id !== null && i < sources.length; i++) {
                try {
                    const src = path.join(dir, sources[i]);
                    if (!fs.existsSync(src)) continue;
                    const dst = path.join(dir, PREV_PREFIX + id + PREV_SUFFIXES[i]);
                    if (fs.existsSync(dst)) continue;      // 不覆蓋
                    fs.renameSync(src, dst);
                    result.rotated++;
                    fresh = id;
                } catch (e) { partial = true; /* 改不了名（被占用）：留著，這次啟動的自動儲存會蓋掉它 */ }
            }
        }
        const files = fs.readdirSync(dir).filter(f => PREV_RE.test(f));
        const groups = new Map();
        for (const f of files) { const g = prevGroupOf(f); groups.set(g.id, g); }
        // 舊組：時間新到舊；同一個時間的，序號大的是後來才改名的，算比較新
        const older = Array.from(groups.values()).filter(g => g.id !== fresh)
            .sort((x, y) => (x.stamp < y.stamp ? 1 : x.stamp > y.stamp ? -1 : y.seq - x.seq));
        const drop = new Set(older.slice(fresh === null || partial ? n : n - 1).map(g => g.id));
        for (const f of files) {
            if (!drop.has(prevGroupOf(f).id)) continue;
            try { fs.unlinkSync(path.join(dir, f)); result.removed++; } catch (e) { /* 刪不掉就留著 */ }
        }
    } catch (e) { /* 資料夾讀不了：不輪替 */ }
    return result;
}

// 作品或學習資料寫好之後更新資訊檔
function noteSaved(dir, name, info) {
    const prev = readJson(path.join(dir, META)) || {};
    const meta = {
        title: typeof prev.title === 'string' ? prev.title : '',
        time: new Date().toISOString(),
        version: info.version || '',
        ml2: prev.ml2 === true,
    };
    if (name === SB3) {
        meta.title = String(info.title || '').slice(0, 200);
        meta.ml2 = info.ml2 === true;
    } else if (name === ML2) {
        meta.ml2 = true;
    }
    return writeMeta(dir, meta);
}

/*
 * HTTP 端點（掛在內建靜態伺服器前面）。回傳的函式：是 /__autosave/ 的請求就處理並回傳 true，否則回傳 false。
 *   POST /__autosave/autosave.sb3?title=<標題>&ml2=0|1   內容＝sb3，串流寫檔
 *   POST /__autosave/autosave-ml2.json                    內容＝學習資料 JSON
 * 只收 POST 這兩個檔名（沒有讀取端點）；一律要帶 X-Autosave-Token（本次啟動的隨機值），否則 403。
 * opts：getDir()→資料夾或 null、token、version、isClosed()→true 之後不再收寫入、maxBytes、fs（測試用）
 */
function makeHandler(opts) {
    const maxBytes = opts.maxBytes || MAX_BYTES;
    const writing = new Set();
    const reply = (res, code, text) => {
        try {
            if (res.headersSent) { res.destroy(); return; }
            res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(text || '');
        } catch (e) { /* 連線已斷 */ }
    };
    return function autosaveHandler(req, res) {
        const url = String(req.url || '');
        if (url.slice(0, URL_PREFIX.length) !== URL_PREFIX) return false;
        try {
            if (!tokenOk(req.headers && req.headers[TOKEN_HEADER], opts.token)) { reply(res, 403, 'Forbidden'); return true; }
            const q = url.indexOf('?');
            const name = q >= 0 ? url.slice(URL_PREFIX.length, q) : url.slice(URL_PREFIX.length);
            const query = new URLSearchParams(q >= 0 ? url.slice(q + 1) : '');
            const dir = opts.getDir();
            if (!dir) { reply(res, 503, 'No autosave folder'); return true; }

            // 白名單：名字必須一字不差是那兩個檔之一（沒有斜線、沒有 ..，寫不到資料夾外）；只收 POST
            if (!isAllowedFile(name) || req.method !== 'POST') { reply(res, 404, 'Not found'); return true; }
            if (opts.isClosed && opts.isClosed()) { reply(res, 503, 'Closing'); return true; }
            if (Number(req.headers['content-length']) > maxBytes) { reply(res, 413, 'Too large'); return true; }
            if (writing.has(name)) { reply(res, 409, 'Busy'); return true; }
            writing.add(name);

            const tmp = path.join(dir, name + '.tmp');
            let out;
            try { out = fs.createWriteStream(tmp); } catch (e) { writing.delete(name); reply(res, 500, 'Write error'); return true; }
            let bytes = 0;
            let settled = false;
            const fail = (code, text) => {
                if (settled) return;
                settled = true;
                writing.delete(name);
                try { req.unpipe(out); } catch (e) { /* ignore */ }
                out.destroy();
                out.once('close', () => rmQuiet(tmp));
                reply(res, code, text);
                try { req.resume(); } catch (e) { /* ignore */ }
            };
            req.on('data', (chunk) => {
                bytes += chunk.length;
                if (bytes > maxBytes) fail(413, 'Too large');
            });
            req.on('error', () => fail(400, 'Request error'));
            req.on('aborted', () => fail(400, 'Aborted'));
            out.on('error', () => fail(500, 'Write error'));
            out.on('finish', () => {
                if (settled) return;
                settled = true;
                writing.delete(name);
                try {
                    if (opts.isClosed && opts.isClosed()) { rmQuiet(tmp); reply(res, 503, 'Closing'); return; }
                    if (bytes === 0 || (name === SB3 && !isZipFile(tmp))) { rmQuiet(tmp); reply(res, 400, 'Bad content'); return; }
                    promote(dir, name);
                    noteSaved(dir, name, { title: query.get('title') || '', ml2: query.get('ml2') === '1', version: opts.version });
                    reply(res, 200, 'ok ' + bytes);
                } catch (e) { rmQuiet(tmp); reply(res, 500, 'Write error'); }
            });
            req.pipe(out);
            return true;
        } catch (e) {
            reply(res, 500, 'Error');
            return true;
        }
    };
}

module.exports = {
    DIRNAME, SB3, ML2, META, CRASH_LOG, ALLOWED_FILES, URL_PREFIX, TOKEN_HEADER, MAX_BYTES, PREV_PREFIX, PREV_KEEP,
    safeMachineName, resolveDir, isAllowedFile, tokenOk, writeFileAtomic, isZipFile,
    readMeta, writeMeta, rotateOnStartup, noteSaved, appendCrashLog, makeHandler,
};
