const { app, BrowserWindow, session, Menu, shell, net, dialog } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const AutosaveStore = require('./autosave-store.js');
const OpenProject = require('./open-project.js');

// ---- 1.6.9：當掉紀錄、自動儲存（主程序端）----
// 自動儲存資料夾：<exe 所在資料夾>\Scratch3-AI-Edu-autosave\<電腦名稱>\（dev 樹在專案目錄，比照 getOverlayRoot）；
// 不能寫就退回暫存資料夾下同名位置；兩邊都不行回傳 null（自動儲存與當掉紀錄都安靜停用）。
// SCRATCH_E2E_AUTOSAVE_DIR：自動化測試用，指定首選資料夾（指到不能寫的地方可測退回路線）。
let WINDOW_NUMBER = null;      // 教學版第二個以上的視窗：2、3、…；第一個是 null
let autosaveDirCache;
function getAutosaveDir() {
    if (autosaveDirCache !== undefined) return autosaveDirCache;
    try {
        const base = process.env.PORTABLE_EXECUTABLE_DIR ||
            (app.isPackaged ? path.dirname(process.execPath) : __dirname);
        const found = AutosaveStore.resolveDir({
            preferred: process.env.SCRATCH_E2E_AUTOSAVE_DIR || null,
            baseDir: base,
            hostname: os.hostname() + (WINDOW_NUMBER ? '-window' + WINDOW_NUMBER : ''),   // 教學版多開：各視窗各存各的
            tmpDir: os.tmpdir(),
        });
        autosaveDirCache = found ? found.dir : null;
        console.log('[autosave] folder:', autosaveDirCache, found && found.fallback ? '(fallback)' : '');
    } catch (e) { autosaveDirCache = null; }
    return autosaveDirCache;
}
function shownVersion() {
    try {
        const pkg = require('./package.json');
        return pkg.displayVersion || pkg.version || '';
    } catch (e) { return ''; }
}
// 當掉紀錄：附加一行到 <自動儲存資料夾>\crash-log.txt。寫失敗就算了，不可丟例外。
function logCrash(kind, details) {
    try {
        const d = details || {};
        const dir = getAutosaveDir();
        if (!dir) return;
        const mb = n => Math.round(n / 1048576) + 'MB';
        const fields = { time: new Date().toISOString(), kind, version: shownVersion() };
        if (d.type !== undefined) fields.type = d.type;
        if (d.name !== undefined) fields.name = d.name;
        fields.reason = d.reason === undefined ? '' : d.reason;
        fields.exitCode = d.exitCode === undefined ? '' : d.exitCode;
        fields.mainRss = mb(process.memoryUsage().rss);
        fields.freeMem = mb(os.freemem()) + '/' + mb(os.totalmem());
        AutosaveStore.appendCrashLog(dir, fields);
    } catch (e) { /* 紀錄失敗不影響使用 */ }
}
// 主程序未捕捉的例外：記錄、程式繼續跑，不跳 Electron 的錯誤框。
// 例外：啟動階段（主視窗第一次載入完成之前）的錯誤仍照 Electron 原本的樣子顯示出來，
// 否則使用者只會看到「什麼都沒發生」。
let startupDone = false;
function describeError(err) {
    try { return String((err && (err.stack || err.message)) || err); } catch (e) { return 'unknown error'; }
}
process.on('uncaughtException', (err) => {
    const text = describeError(err);
    try { console.error('[uncaughtException]', text); } catch (e) { /* ignore */ }
    logCrash('uncaughtException', { reason: text });
    if (!startupDone) {
        try { dialog.showErrorBox('A JavaScript error occurred in the main process', 'Uncaught Exception:\n' + text); } catch (e) { /* ignore */ }
    }
});
process.on('unhandledRejection', (reason) => {
    const text = describeError(reason);
    try { console.error('[unhandledRejection]', text); } catch (e) { /* ignore */ }
    logCrash('unhandledRejection', { reason: text });
});
// 這次啟動的隨機 token：/__autosave/ 端點只收帶這個值的請求。只在主程序呼叫頁面函式時當參數傳入。
const AUTOSAVE_TOKEN = crypto.randomBytes(24).toString('hex');
let autosaveClosed = false;     // 正常結束流程開始後不再收自動儲存
const E2E_AUTOSAVE_MS = Number(process.env.SCRATCH_E2E_AUTOSAVE_MS);
const AUTOSAVE_MS = E2E_AUTOSAVE_MS >= 500 ? E2E_AUTOSAVE_MS : 180000;          // 每 3 分鐘

// Single-instance lock. If a previous instance is still shutting down (its
// renderer wedged in an ml5/tfjs loop) it may still hold the webcam; letting a
// second instance launch would have both processes fight over the camera and
// the new one loses ("device in use"). Refuse the second launch and focus the
// existing window instead.
//
// 1.7.3（D-2026-0030）：
//   - 教學版可以同時開多個（比較作品用）：拿不到鎖也照常啟動，領一個視窗編號（自動儲存資料夾用；標題不標編號，使用者 2026-12-20 裁定）。
//     比賽版維持只能開一個。
//     免安裝版外殼原本每次都解壓到同一個資料夾，而且解壓前會先清空它：程式開著時再啟動一次，
//     正在執行那一份的檔案（resources.pak、locales…）會被刪掉，新視窗就變成一堆樣式碼文字，外殼自己也卡住。
//     package.json 的 portable.unpackDirName 設成 true 之後，每次啟動各自解壓到自己的暫存資料夾。
//   - 用作品檔啟動（開啟檔案→選這個程式）：啟動參數裡有 .sb3 就載入；比賽版程式已經開著時，
//     第二次啟動帶來的作品檔交給原視窗載入（有未存內容頁面會先問）。
const TEACHING_EDITION = (function () {
    try { return require('./package.json').teachingEdition === true; } catch (e) { return false; }
})();
const isExistingFile = (f) => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } };
const isRunningProcess = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e && e.code === 'EPERM'; } };
const STARTUP_PROJECT = OpenProject.projectFileFromArgs(process.argv, process.cwd(), isExistingFile);
let mainWindow = null;

function openProjectInWindow(win, file) {
    const run = (js) => win.webContents.executeJavaScript(js, true);
    return OpenProject.openInPage(run, fs.readFileSync, file, { tries: 120, sleep: () => new Promise((r) => setTimeout(r, 500)) })
        .then((result) => {
            console.log('[open-project]', result, path.basename(file));
            if (result !== 'unreadable' && result !== 'timeout') return;
            dialog.showMessageBox(win, { type: 'warning', title: 'Scratch3 AI 教育版', message: '無法開啟這個作品檔', detail: file, buttons: ['確定'] }).catch(() => {});
        }).catch(() => {});
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock && TEACHING_EDITION) {
    WINDOW_NUMBER = OpenProject.claimWindowNumber(path.join(os.tmpdir(), 'Scratch3-AI-Edu-windows'), process.pid, isRunningProcess);
    if (WINDOW_NUMBER === null) app.exit(0);
    // 瀏覽器資料（快取等）各視窗分開放，才不會互搶同一份
    else app.setPath('userData', app.getPath('userData') + '-window' + WINDOW_NUMBER);
} else if (!gotSingleInstanceLock) {
    app.exit(0);
} else {
    app.on('second-instance', (event, argv, workingDirectory) => {
        if (TEACHING_EDITION) return;      // 教學版：新的那一個會自己開視窗
        const win = mainWindow;
        if (!win || win.isDestroyed()) return;
        if (win.isMinimized()) win.restore();
        win.focus();
        const file = OpenProject.projectFileFromArgs(argv, workingDirectory, isExistingFile);
        if (file) openProjectInWindow(win, file);
    });
}

// Defensive switches kept after Electron 28 → 33 upgrade. Electron 33 ships
// Chromium 130 which fixed many renderer crash regressions; keeping these as
// known-good Win11 workarounds in case AV/security software is still injecting.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,RendererCodeIntegrity');
// 視窗在背景時不降速（D-2026-0037），與 createWindow 的 backgroundThrottling: false 同一件事：
// 不降計時器、不降繪圖程序的優先權。
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// 競賽公平性（2026-09-23）：硬封鎖獨立顯卡。
//
// 兩段機制，都在 GPU 程序啟動前決定，不需要重啟（portable 的 NSIS 包裝器
// 會在內層 exe 退出後清暫存目錄，app.relaunch 會踩到被清掉的路徑，禁用）：
//   1. 雙顯卡機（內顯＋獨顯）：下方 forceIntegratedGpuPreference() 讓 Windows
//      把整個程式導到內顯，速度正常。
//   2. 只有獨顯的機器：這裡直接停用硬體加速——AI 模型與舞台改用 CPU 軟體
//      算圖，獨顯完全不參與（速度大幅下降屬預期，這正是公平性的目的）。
// 這個封鎖沒有命令列解除方式；只有教學版（package.json 帶 teachingEdition）不套用。
// F2 報告另外會偵測獨顯並判「不符競賽資格」。
//
// 偵測策略：先用登錄檔顯示卡驅動清單快篩（~50ms；純內顯的教室機在這裡就
// 返回，零負擔），有疑似獨顯才用 CIM 查「現存且正常」的顯示裝置確認——
// 登錄檔會殘留已拔除裝置的舊條目，不能直接當現況。
// 教師教學版（2026-10-15）：package.json 帶 teachingEdition 時，三項競賽限制
// （獨顯封鎖、強制內顯、16GB 上限）全部不套用；比賽版不帶這個欄位。
const LIFT_GPU_LOCKS = TEACHING_EDITION;

// 免安裝版的程式本體解壓在 %TEMP%：啟動時把那些檔的日期改成現在（原因見 unpacked-files.js，D-2026-0027）。
// PORTABLE_EXECUTABLE_DIR 只有免安裝版外殼會設；開發樹與資料夾版不動。
if (process.platform === 'win32' && app.isPackaged && process.env.PORTABLE_EXECUTABLE_DIR) {
    try {
        const dates = require('./unpacked-files.js').refreshFileDates(path.dirname(process.execPath), new Date());
        console.log('[unpacked-files] refreshed ' + dates.refreshed + ', failed ' + dates.failed);
    } catch (e) { console.warn('[unpacked-files]', e && e.message); }
}
const { classifyGpu } = require('./app/benchmark-device.js');
// 公平性補強（2026-11-19）：reg／powershell 一律用絕對路徑、不經 cmd（PATH 放假的同名檔沒有用）；
// 系統資料夾看本程序已載入的 ntdll.dll 在哪裡，不讀環境變數。
const Guard = require('./competition-guard.js');
let systemToolsCache = null;
function systemTools() {
    if (systemToolsCache) return systemToolsCache;
    let dir = null;
    try { dir = Guard.systemDirFromSharedObjects(process.report.getReport().sharedObjects); } catch (e) { /* 取不到就退回下面 */ }
    systemToolsCache = Guard.systemTools(dir || 'C:\\Windows\\System32');
    return systemToolsCache;
}
// 覆蓋式更新（2026-10-21）：exe 不動，改動的 app/ 檔案下載到 exe 旁
// Scratch3-AI-Edu-updates\<版本>\，啟動時由靜態伺服器優先提供。判斷在
// app/update-overlay.js、磁碟與網路在 update-check.js；這裡只接線。
const Overlay = require('./app/update-overlay.js');
const UpdateCheck = require('./update-check.js');
// 更新網址：package.json 的 updateManifestUrl（比賽版不帶＝完全不連網），命令列
// --update-url 可覆寫（測試用；manifest 仍要驗簽，所以不構成漏洞），--no-update 關閉。
const NO_UPDATE = process.argv.some(arg => arg.toLowerCase() === '--no-update');
const UPDATE_URL = (function () {
    const i = process.argv.indexOf('--update-url');
    if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
    try { return require('./package.json').updateManifestUrl || null; } catch (e) { return null; }
})();
let gpuBlocked = false;

function enforceGpuFairness() {
    if (process.platform !== 'win32' || !app.isPackaged || LIFT_GPU_LOCKS) return;
    // 把顯示卡程序併進主程序的參數會讓下面的封鎖管不到它：拿掉，照常啟動
    Guard.FORBIDDEN_SWITCHES.forEach((name) => {
        if (!app.commandLine.hasSwitch(name)) return;
        app.commandLine.removeSwitch(name);
        console.log('[gpu-fairness] 已忽略參數 --' + name);
    });
    const { execFileSync } = require('child_process');
    const tools = systemTools();
    let driverDescs = [];
    try {
        const listing = execFileSync(tools.reg, ['query',
            'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}',
            '/s', '/v', 'DriverDesc'], { encoding: 'utf8' });
        driverDescs = Array.from(listing.matchAll(/DriverDesc\s+REG_SZ\s+(.+)/g))
            .map(match => match[1].trim());
    } catch (e) {
        return; // 讀不到就不封鎖，寧可放行也不要害正常機器開不起來
    }
    if (!driverDescs.map(classifyGpu).includes('discrete')) return;

    let presentNames;
    try {
        const out = execFileSync(tools.powershell, ['-NoProfile', '-Command',
            '(Get-CimInstance Win32_VideoController | Where-Object { $_.ConfigManagerErrorCode -eq 0 }).Name'],
            { encoding: 'utf8', timeout: 15000 });
        presentNames = out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    } catch (e) {
        presentNames = driverDescs; // CIM 失敗退回驅動清單（可能含舊裝置，偏保守）
    }
    const classes = presentNames.map(classifyGpu);
    if (classes.includes('discrete') && !classes.includes('integrated')) {
        app.disableHardwareAcceleration();
        gpuBlocked = true;
        console.log('[gpu-fairness] 只有獨立顯卡，已停用硬體加速：',
            presentNames.join(' / '));
    } else if (classes.includes('discrete') && classes.includes('integrated')) {
        // 雙顯卡：除了下方的 GpuPreference「省電」偏好，這裡再從 DirectX
        // 轉接器資料庫查出內顯的 LUID，直接指名要 Chromium 用它——雙保險，
        // 不受 OEM 驅動改寫偏好的影響。查不到就靠偏好，不影響啟動。
        const integratedNames = presentNames.filter(n => classifyGpu(n) === 'integrated');
        const luid = require('./app/gpu-select.js').findAdapterLuid(integratedNames, tools.reg);
        if (luid) {
            app.commandLine.appendSwitch('use-adapter-luid', luid);
            console.log('[gpu-fairness] 雙顯卡，已指名內顯運算：',
                integratedNames.join(' / '), 'luid=' + luid);
        } else {
            console.log('[gpu-fairness] 雙顯卡，查不到內顯 LUID，改靠 GpuPreference 偏好');
        }
    }
}
enforceGpuFairness();

// 競賽公平性（2026-09-24）：整個程式（含所有子程序）的記憶體用量上限 16GB。
// 用 Windows Job Object 的 JOB_OBJECT_LIMIT_JOB_MEMORY 掛在主程序上，之後
// 產生的子程序自動繼承。程式實際用量約 1~2GB、記憶體大小對辨識速度無影響
// （實地資料：8GB 與 16GB 機器同分），這個上限實務上不會被碰到——目的是
// 讓大記憶體機器與規格機在規則上等價，並防止失控專案吃光記憶體。
// Job 物件在 PowerShell 程序結束後仍存續（有程序掛在 job 上就不會消滅）。
function applyMemoryCap() {
    if (process.platform !== 'win32' || TEACHING_EDITION) return;
    const CAP_BYTES = '17179869184'; // 16GB
    const script = [
        'param([uint32]$TargetPid, [uint64]$LimitBytes)',
        "Add-Type @'",
        'using System;',
        'using System.Runtime.InteropServices;',
        'public static class JobCap {',
        '  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]',
        '  public static extern IntPtr CreateJobObjectW(IntPtr a, string n);',
        '  [DllImport("kernel32.dll", SetLastError=true)]',
        '  public static extern bool SetInformationJobObject(IntPtr h, int c, IntPtr i, uint l);',
        '  [DllImport("kernel32.dll", SetLastError=true)]',
        '  public static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);',
        '  [DllImport("kernel32.dll", SetLastError=true)]',
        '  public static extern IntPtr OpenProcess(uint a, bool i, uint pid);',
        '  [StructLayout(LayoutKind.Sequential)] public struct BASIC {',
        '    public long PerProcessUserTimeLimit; public long PerJobUserTimeLimit; public uint LimitFlags;',
        '    public UIntPtr MinimumWorkingSetSize; public UIntPtr MaximumWorkingSetSize; public uint ActiveProcessLimit;',
        '    public UIntPtr Affinity; public uint PriorityClass; public uint SchedulingClass; }',
        '  [StructLayout(LayoutKind.Sequential)] public struct IOC {',
        '    public ulong RO; public ulong WO; public ulong OO; public ulong RT; public ulong WT; public ulong OT; }',
        '  [StructLayout(LayoutKind.Sequential)] public struct EXTENDED {',
        '    public BASIC BasicLimitInformation; public IOC IoInfo;',
        '    public UIntPtr ProcessMemoryLimit; public UIntPtr JobMemoryLimit;',
        '    public UIntPtr PeakProcessMemoryUsed; public UIntPtr PeakJobMemoryUsed; }',
        '  public static string Apply(uint pid, ulong limit) {',
        '    IntPtr job = CreateJobObjectW(IntPtr.Zero, null);',
        '    if (job == IntPtr.Zero) return "FAIL create";',
        '    EXTENDED info = new EXTENDED();',
        '    info.BasicLimitInformation.LimitFlags = 0x200; // JOB_OBJECT_LIMIT_JOB_MEMORY',
        '    info.JobMemoryLimit = (UIntPtr)limit;',
        '    int size = Marshal.SizeOf(info);',
        '    IntPtr ptr = Marshal.AllocHGlobal(size);',
        '    Marshal.StructureToPtr(info, ptr, false);',
        '    if (!SetInformationJobObject(job, 9, ptr, (uint)size)) return "FAIL setinfo " + Marshal.GetLastWin32Error();',
        '    IntPtr proc = OpenProcess(0x0101, false, pid); // SET_QUOTA | TERMINATE',
        '    if (proc == IntPtr.Zero) return "FAIL open " + Marshal.GetLastWin32Error();',
        '    if (!AssignProcessToJobObject(job, proc)) return "FAIL assign " + Marshal.GetLastWin32Error();',
        '    return "CAPPED " + limit;',
        '  }',
        '}',
        "'@",
        'Write-Output ([JobCap]::Apply($TargetPid, $LimitBytes))',
    ].join('\r\n');
    try {
        const scriptPath = path.join(os.tmpdir(), `ai-edu-memcap-${process.pid}.ps1`);
        fs.writeFileSync(scriptPath, script);
        const out = require('child_process').execFileSync(systemTools().powershell, [
            '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath,
            String(process.pid), CAP_BYTES,
        ], { encoding: 'utf8', timeout: 30000 }).trim();
        try { fs.unlinkSync(scriptPath); } catch (e) { /* 留著也無妨 */ }
        console.log('[memory-cap]', out);
    } catch (e) {
        console.warn('[memory-cap] 套用失敗（不影響啟動）：', e && e.message);
    }
}
applyMemoryCap();

// 競賽公平性（2026-09-23）：把本程式在 Windows 的 GPU 偏好設成「省電」。
// 雙 GPU 機器（內顯＋獨顯）上，Windows 會因此讓整個程式改用內顯，
// 讓帶獨顯的機器與競賽規範的內顯機器同條件（HKCU\...\UserGpuPreferences，
// 與「設定 > 顯示 > 顯示卡」的每程式偏好同一機制）。
// 限制：桌機把內顯在 BIOS 關掉、或螢幕接在獨顯上時，沒有內顯可切，等於
// 無效——執法主體是 F2 報告的「競賽合規檢查」（獨顯直接判不合規）。
// portable 每次解壓路徑都不同，登錄條目會累積，順手清掉路徑已不存在的舊條目。
// 必須在 GPU 程序啟動（建立第一個視窗）之前寫入。
function forceIntegratedGpuPreference() {
    if (process.platform !== 'win32' || !app.isPackaged || LIFT_GPU_LOCKS || gpuBlocked) return;
    const { execFileSync } = require('child_process');
    const REG = systemTools().reg;
    const KEY = 'HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences';
    try {
        execFileSync(REG, ['add', KEY, '/v', process.execPath, '/d', 'GpuPreference=1;', '/f'],
            { stdio: 'ignore' });
    } catch (e) {
        console.warn('[gpu-preference] write failed:', e && e.message);
    }
    try {
        const listing = execFileSync(REG, ['query', KEY], { encoding: 'utf8' });
        listing.split(/\r?\n/).forEach((line) => {
            const match = line.match(/^\s{4}(\S.*?\\Scratch3-AI-Edu\.exe)\s+REG_SZ/i);
            if (!match) return;
            const entryPath = match[1];
            if (entryPath.toLowerCase() === process.execPath.toLowerCase()) return;
            if (!/\\Temp\\/i.test(entryPath)) return;
            if (fs.existsSync(entryPath)) return;
            try {
                execFileSync(REG, ['delete', KEY, '/v', entryPath, '/f'], { stdio: 'ignore' });
            } catch (e) { /* 別的程序搶先刪了也無妨 */ }
        });
    } catch (e) { /* 鍵不存在（從未設定過）屬正常 */ }
}
forceIntegratedGpuPreference();

// Chromium 70+ blocks <video>/<audio> autoplay until the user clicks the page.
// All ml5 extensions (ML2Scratch / TM / handpose / facemesh) attach the camera
// MediaStream to a <video> with srcObject and rely on autoplay to push frames
// in — without it the element stays black, `loadeddata` never fires, and the
// first ml5 inference call throws "The video element has not loaded data yet".
// Same root cause for the AudioContext warnings spammed in the console.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// GPU left enabled. All three model-based extensions (ml2scratch, handpose,
// facemesh) rely on the WebGL tfjs backend. ml2scratch was previously hard-coded
// to tf.setBackend('cpu') at module load, which made it unusable alongside
// handpose/facemesh in the same project. The extension source has been patched
// to attempt WebGL first and fall back to CPU only if WebGL context creation
// fails (look for `[ml2scratch] WebGL backend unavailable` in the renderer
// console — if you see that, this machine has no working GPU and per-frame
// extensions will be slow).
// If a target machine crashes on Chromium GPU init, re-enable this switch:
// app.commandLine.appendSwitch('disable-gpu');

// scratch-gui is built assuming an HTTP origin. Loading via file:// trips obscure
// Chromium GPU/security paths that crash the renderer (STATUS_ACCESS_VIOLATION).
// Spin up a tiny localhost static file server inside the Electron main process
// and point BrowserWindow at it instead.
// In portable mode, electron-builder sets PORTABLE_EXECUTABLE_DIR to the folder
// the EXE was launched from. Users can drop their Teachable Machine model
// folders into <EXE-dir>/user-models/<name>/ and load them via the URL
// /user-models/<name>/ in the Scratch TM blocks. This overlays the read-only
// samples bundled inside the asar package.
function getExternalUserModelsDir() {
    const exeDir = process.env.PORTABLE_EXECUTABLE_DIR;
    if (!exeDir) return null;
    const candidate = path.join(exeDir, 'user-models');
    try {
        if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch (e) { /* not present */ }
    return null;
}

// 更新覆蓋的根資料夾：portable 在 exe 旁；dev 樹（electron.exe .）在專案目錄，
// 讓 e2e 不用建 exe 也能放假覆蓋進去測。
function getOverlayRoot() {
    const base = process.env.PORTABLE_EXECUTABLE_DIR ||
        (app.isPackaged ? path.dirname(process.execPath) : __dirname);
    return path.join(base, UpdateCheck.OVERLAY_DIRNAME);
}

// 視窗開好 5 秒後才在背景查更新，不跟 bundle 解析搶資源；離線、逾時、唯讀都只記 log。
// net.fetch 走 Chromium 網路層，吃系統 proxy 設定（學校網路多半要）。下載完成的
// 更新下次啟動才生效，這一輪不換檔。
function scheduleUpdateCheck() {
    if (NO_UPDATE || !UPDATE_URL) return;
    setTimeout(() => {
        UpdateCheck.checkForUpdate({
            manifestUrl: UPDATE_URL,
            baseVersion: app.getVersion(),
            installedVersion: activeOverlay ? activeOverlay.version : null,
            overlayRoot: getOverlayRoot(),
            publicKeyPem: Overlay.UPDATE_PUBLIC_KEY_PEM,
            fetch: net.fetch,
        }).then(result => {
            if (result.status === 'downloaded') downloadedVersion = result.version;
        }).catch(err => console.warn('[update] 例外（不影響使用）：', err && err.message));
    }, 5000);
}

// ---- 1.6.8：靜態伺服器讀檔不經 TEMP ----
// 舊寫法對 asar 內的檔開 createReadStream：Electron 的 fs.open 遇到 asar 路徑會先把檔案
// 複製到 %TEMP%\<uuid>.tmp.<副檔名> 再開（asar-fs-wrapper 的 copyFileOut）。TEMP 被還原
// 系統導走、暫存檔被清掉時就 ENOENT，串流沒接 error → 主程序未捕捉例外（現場回報：
// 「A JavaScript error occurred in the main process … open '…\TEMP\<uuid>.tmp.png'」）。
// 現在：程式內建的檔（rootDir 底下，exe 裡就是 asar）用 fs.readFile——Electron 直接從封存檔
// 的 fd 讀，不複製；exe 旁的 user-models 與更新覆蓋是真的磁碟檔，維持串流（大檔不吃記憶體）
// 但接 error。兩條路都等確定讀得到才送 200，任何失敗只回 4xx／5xx，不丟例外。
const STATIC_MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js':   'application/javascript; charset=utf-8',
    '.mjs':  'application/javascript; charset=utf-8',
    '.wasm': 'application/wasm',
    '.json': 'application/json; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.svg':  'image/svg+xml',
    '.png':  'image/png',
    '.jpg':  'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif':  'image/gif',
    '.ico':  'image/x-icon',
    '.wav':  'audio/wav',
    '.mp3':  'audio/mpeg',
    '.woff': 'font/woff',
    '.woff2':'font/woff2',
    '.ttf':  'font/ttf',
    '.hex':  'application/octet-stream',
    '.map':  'application/json',
    '.txt':  'text/plain; charset=utf-8',
};
function makeStaticHandler(rootDir, externalUserModels, activeOverlay) {
    const fail = (res, code, text) => {
        try {
            if (res.headersSent) { res.destroy(); return; }
            res.writeHead(code); res.end(text);
        } catch (e) { /* 連線已斷 */ }
    };
    return (req, res) => {
        let reqPath;
        try { reqPath = decodeURI((req.url || '/').split('?')[0]); } catch (e) { fail(res, 400, 'Bad request'); return; }
        const safePath = path.normalize(reqPath).replace(/^([\/\\]+)/, '');
        let filePath = path.join(rootDir, safePath || 'index.html');
        let bundled = true;     // true＝程式內建（asar）；false＝exe 旁的真實磁碟檔

        // path traversal guard
        if (!filePath.startsWith(rootDir)) {
            res.writeHead(403); res.end('Forbidden'); return;
        }

        // Overlay: /user-models/* requests check the external folder first
        // (next to the EXE), falling through to the bundled samples in
        // app/user-models/ if no external file exists. This is the only
        // way for users to add their own TM models to a portable EXE
        // whose app/ is read-only inside the asar archive.
        if (externalUserModels && safePath.startsWith('user-models/')) {
            const externalPath = path.join(externalUserModels, safePath.slice('user-models/'.length));
            if (externalPath.startsWith(externalUserModels)) {
                try {
                    if (fs.statSync(externalPath).isFile()) {
                        filePath = externalPath;
                        bundled = false;
                    }
                } catch (e) { /* not in external, use bundled */ }
            }
        }

        // 更新覆蓋：只有生效覆蓋的 manifest 清單內的檔才改從更新資料夾讀，
        // 其餘照舊走 asar（白名單與路徑守門在 overlayFilePath）。
        const overlayPath = Overlay.overlayFilePath(safePath.replace(/\\/g, '/'), activeOverlay);
        if (overlayPath) { filePath = overlayPath; bundled = false; }

        fs.stat(filePath, (err, stats) => {
            if (err) {
                fail(res, 404, 'Not found'); return;
            }
            if (stats.isDirectory()) {
                filePath = path.join(filePath, 'index.html');
            }
            const ext = path.extname(filePath).toLowerCase();
            const headers = {
                'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
                'Cache-Control': 'no-cache',
                // ml5 fetches mobilenet from googleapis (cross-origin); webRequest
                // redirects to this local server but the CORS check still applies
                // to the final response. Without this header the browser blocks
                // the fetch and ml5's knnClassifier ends up uninitialized, causing
                // "Cannot read properties of null (reading 'classify')" on train.
                'Access-Control-Allow-Origin': '*',
            };
            const readFailed = (e) => {
                const missing = e && (e.code === 'ENOENT' || e.code === 'EISDIR' || e.code === 'ENOTDIR');
                if (!missing) console.warn('[static-server] 讀檔失敗：', safePath, e && e.message);
                fail(res, missing ? 404 : 500, missing ? 'Not found' : 'Read error');
            };
            if (bundled) {
                fs.readFile(filePath, (e, buf) => {
                    if (e) { readFailed(e); return; }
                    try { res.writeHead(200, headers); res.end(buf); } catch (e2) { fail(res, 500, 'Read error'); }
                });
                return;
            }
            let stream;
            try { stream = fs.createReadStream(filePath); } catch (e) { readFailed(e); return; }
            stream.on('error', readFailed);                 // 還沒送出→404／500；送到一半→中斷連線
            stream.once('open', () => {
                try { res.writeHead(200, headers); stream.pipe(res); } catch (e) { stream.destroy(); fail(res, 500, 'Read error'); }
            });
            res.on('close', () => { stream.destroy(); });   // 頁面中途取消：關檔
        });
    };
}

function startStaticServer(rootDir, activeOverlay) {
    const externalUserModels = getExternalUserModelsDir();
    if (externalUserModels) {
        console.log(`[static-server] overlaying user-models from ${externalUserModels}`);
    }
    return new Promise((resolve, reject) => {
        const staticHandler = makeStaticHandler(rootDir, externalUserModels, activeOverlay);
        // 1.6.9：/__autosave/ 端點（帶 token 才收）；其餘請求照舊走靜態伺服器
        const autosaveHandler = AutosaveStore.makeHandler({
            getDir: getAutosaveDir,
            token: AUTOSAVE_TOKEN,
            version: shownVersion(),
            isClosed: () => autosaveClosed,
        });
        const server = http.createServer((req, res) => {
            if (autosaveHandler(req, res)) return;
            staticHandler(req, res);
        });

        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            resolve({ server, port: server.address().port });
        });
    });
}

let serverInstance = null;
let activeOverlay = null;   // 這次啟動生效的更新覆蓋（scanOverlays 的結果），沒有就 null
let downloadedVersion = null; // 這次啟動在背景下載完成的更新版本（下次啟動才生效）

// License & credits window (opened with F1). Required because this is a
// recompiled/modified build: the bundled Scratch sample assets are CC BY-SA 2.0
// and the Stretch3 AI extensions are AGPL-3.0, so attribution and the offer of
// source must be shown in-app. The full text also ships as 授權與致謝.txt next to
// the EXE and inside app/.
let creditsWin = null;
function openCredits(port) {
    if (creditsWin && !creditsWin.isDestroyed()) {
        creditsWin.focus();
        return;
    }
    creditsWin = new BrowserWindow({
        width: 780,
        height: 740,
        title: '授權與致謝',
        backgroundColor: '#f7f9fc',
        autoHideMenuBar: true,
        webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    creditsWin.setMenuBarVisibility(false);
    // Open the (informational) external links in the user's real browser instead
    // of spawning blank Electron windows; offline they simply won't load.
    creditsWin.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
    creditsWin.loadURL(`http://127.0.0.1:${port}/credits.html`);
    creditsWin.on('closed', () => { creditsWin = null; });
}

// Performance check window (opened with F2). Schools deploy this build to lab
// machines with no discrete GPU, where the deciding factor is the integrated
// GPU + display driver rather than the CPU model: a machine running Microsoft
// Basic Display Adapter silently falls back to the tfjs CPU backend and is an
// order of magnitude slower, which no spec sheet reveals. benchmark.html loads
// the bundled models and measures the machine directly, then scores it.
//
// It deliberately depends on ml5.min.js only, never on lib.min.js, so it cannot
// affect the Scratch bundle. The version is passed in the query string because
// the renderer has no other way to learn it without adding IPC.
let benchmarkWin = null;
function openBenchmark(port) {
    if (benchmarkWin && !benchmarkWin.isDestroyed()) {
        benchmarkWin.focus();
        return;
    }
    benchmarkWin = new BrowserWindow({
        width: 900,
        height: 860,
        title: '效能檢測',
        backgroundColor: '#f7f9fc',
        autoHideMenuBar: true,
        webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    benchmarkWin.setMenuBarVisibility(false);
    // Real RAM measured in the main process: the renderer's deviceMemory is
    // quantised and capped at 8 by Chromium, useless for a 16GB spec check.
    const totalMemGb = Math.round(os.totalmem() / (1024 ** 3));
    // CPU 型號同樣只有主程序讀得到（os.cpus）——競賽合規檢查要核對 i5~i7，
    // 靠填報會有落差，改成實測直接印在報告上。
    const cpus = os.cpus();
    const cpuModel = (cpus && cpus.length && cpus[0].model) ? cpus[0].model.trim() : '';
    // 顯示版號：package.json 的 displayVersion 優先（new1.0.0 這類非 semver 的
    // 測試線編號放不進 version 欄位），沒有就用正常版號。
    let displayVersion = app.getVersion();
    // 建置日期（package.json buildDate，選填）：F2 報告分辨「哪一個 1.6.0」。覆蓋更新時仍是內建 exe 的日期。
    let buildDate = '';
    try {
        const pkg = require('./package.json');
        if (pkg.displayVersion) displayVersion = pkg.displayVersion;
        if (typeof pkg.buildDate === 'string') buildDate = pkg.buildDate;
    } catch (e) { /* 照舊 */ }
    // 有生效的更新覆蓋時，報告顯示覆蓋的版號，並用 upd 參數註明內建版與更新狀態，
    // 學校回報問題時才分得出「哪一個 1.6.0」。
    let updateNote = '';
    if (activeOverlay) {
        updateNote = `已套用更新 ${activeOverlay.version}（內建 ${displayVersion}）`;
        displayVersion = activeOverlay.displayVersion;
    } else if (downloadedVersion) {
        updateNote = `已下載更新 ${downloadedVersion}，下次啟動生效`;
    }
    benchmarkWin.loadURL(
        `http://127.0.0.1:${port}/benchmark.html?v=${encodeURIComponent(displayVersion)}` +
        `&mem=${totalMemGb}&cpu=${encodeURIComponent(cpuModel)}` +
        (gpuBlocked ? '&gpublock=1' : '') +
        (buildDate ? `&bd=${encodeURIComponent(buildDate)}` : '') +
        (updateNote ? `&upd=${encodeURIComponent(updateNote)}` : ''));
    benchmarkWin.on('closed', () => { benchmarkWin = null; });
}

// Boot splash. The portable EXE shows splash.bmp while NSIS unpacks
// (build.portable.splashImage), but that disappears the moment Electron
// launches, and on lab machines the renderer still needs several seconds to
// parse the Scratch bundle — dead air that makes people double-click the EXE
// again. This small always-on-top card bridges the gap; createWindow closes
// it on the main window's first did-finish-load (about:blank loads only
// happen at shutdown), with a timeout in case loading never completes.
function createLoadingSplash() {
    const splash = new BrowserWindow({
        width: 400, height: 210,
        frame: false, resizable: false, closable: false,
        skipTaskbar: true, alwaysOnTop: true,
        backgroundColor: '#ffffff',
        webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    // 與解壓縮階段的 splash.bmp 同一套視覺（頂部品牌彩條＋三色圓點），讓兩段
    // 載入畫面看起來是同一件事的延續。
    splash.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
        '<!doctype html><meta charset="utf-8"><body style="margin:0;height:100vh;' +
        'display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;' +
        'background:linear-gradient(180deg,#ffffff,#e6f0fc);border:1px solid #cbd6e8;' +
        "font-family:'Microsoft JhengHei',sans-serif;user-select:none;cursor:default\">" +
        '<div style="height:6px;flex:none;' +
        'background:linear-gradient(90deg,#4c97ff,#9966ff,#ff8c1a)"></div>' +
        '<div style="flex:1;display:flex;flex-direction:column;' +
        'align-items:center;justify-content:center">' +
        '<div style="display:flex;gap:12px;margin-bottom:18px">' +
        '<i style="width:13px;height:13px;border-radius:50%;background:#4c97ff;' +
        'animation:b 1.2s ease-in-out infinite"></i>' +
        '<i style="width:13px;height:13px;border-radius:50%;background:#9966ff;' +
        'animation:b 1.2s ease-in-out .2s infinite"></i>' +
        '<i style="width:13px;height:13px;border-radius:50%;background:#ff8c1a;' +
        'animation:b 1.2s ease-in-out .4s infinite"></i></div>' +
        '<div style="font-size:18px;font-weight:700;color:#17233a">Scratch3 + AI 教育版</div>' +
        '<div style="font-size:13px;color:#4a5568;margin-top:8px">程式載入中，請稍候</div>' +
        '</div><style>@keyframes b{0%,80%,100%{transform:translateY(0);opacity:.45}' +
        '40%{transform:translateY(-9px);opacity:1}}</style></body>'));
    return splash;
}

function createWindow(port, splash) {
    const closeSplash = () => {
        if (splash && !splash.isDestroyed()) splash.destroy();
    };
    const win = new BrowserWindow({
        width: 1280,
        height: 820,
        minWidth: 1024,
        minHeight: 720,
        title: 'Scratch3 + AI 擴展教學版',
        icon: path.join(__dirname, 'icon.ico'),
        backgroundColor: '#ffffff',
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            // 視窗在背景或縮小時不降速（D-2026-0037）：ML2Scratch 的辨識用計時器，
            // 被降速後一秒只剩一次。代價是在背景時仍佔用處理器。
            backgroundThrottling: false,
            // Camera release (stopping webcam tracks before exit so the device is
            // not left locked) is handled by a bootstrap prepended to the TOP of
            // app/lib.min.js — search for /*__camBootstrap__*/. It must run in the
            // page's MAIN world to wrap the getUserMedia the bundle actually calls;
            // a preload can't (isolated world) and inline injection is blocked by
            // the page CSP, so the bundle itself is the only reliable place. The
            // preload below is retained only as a harmless no-op fallback.
            preload: path.join(__dirname, 'preload.js'),
        },
    });

    Menu.setApplicationMenu(null);
    win.setMenuBarVisibility(false);

    // 教學版在標題列與工作列標明身分，現場一眼就能和比賽版分開。頁面每次
    // 改 document.title 都會蓋掉視窗標題，所以攔下來重組。
    if (TEACHING_EDITION) {
        const markTitle = pageTitle => `【教學版】${pageTitle}`;
        win.setTitle(markTitle(win.getTitle()));
        win.on('page-title-updated', (event, pageTitle) => {
            event.preventDefault();
            win.setTitle(markTitle(pageTitle));
        });
    }

    // Menu.setApplicationMenu(null) also kills the default Ctrl+R / F5 reload
    // accelerators. Students need a way to fully reset the renderer between
    // camera-based extensions because ml5/handpose/facemesh each call
    // getUserMedia independently and don't release the MediaStream, so the
    // second extension can fail with "device in use" on webcams whose driver
    // refuses concurrent handles. A page reload tears the whole renderer down
    // and frees every WebGL context and camera handle. F12 no longer opens
    // DevTools (D-2026-0027).
    win.webContents.on('before-input-event', (event, input) => {
        if (input.type !== 'keyDown') return;
        const ctrl = input.control || input.meta;
        if (ctrl && input.key.toLowerCase() === 'r') {
            win.webContents.reloadIgnoringCache();
            event.preventDefault();
        } else if (input.key === 'F5') {
            win.webContents.reload();
            event.preventDefault();
        } else if (input.key === 'F12') {
            // 比賽版與教學版都不開開發者工具（D-2026-0027）：誤觸 F12 會蓋住畫面，解壓檔讀不到時整個視窗變成樣式碼文字。
            event.preventDefault();
        } else if (input.key === 'F1') {
            openCredits(port);
            event.preventDefault();
        } else if (input.key === 'F2') {
            openBenchmark(port);
            event.preventDefault();
        }
    });

    // ---- 1.6.9：當掉紀錄 ----
    // 頁面程序結束、載入失敗、沒有回應：一律只寫 crash-log.txt，不重新整理頁面、不跳任何視窗。
    // 使用者自己關掉程式重開；自動儲存的檔在自動儲存資料夾，要用自己去開。
    let exiting = false;
    let autosaveTickBusy = false;
    let unresponsiveLogged = false;
    win.webContents.on('did-fail-load', (e, code, desc, url, isMainFrame) => {
        console.error('[did-fail-load]', code, desc, url);
        // -3＝ERR_ABORTED（重新整理、換頁打斷上一次載入），不是真的失敗
        if (!isMainFrame || code === -3 || exiting) return;
        logCrash('did-fail-load', { reason: code + ' ' + desc });
    });
    win.webContents.on('render-process-gone', (e, details) => {
        console.error('[render-process-gone]', details);
        logCrash('render-process-gone', details);
        autosaveTickBusy = false;
    });
    win.webContents.on('unresponsive', () => {
        console.error('[renderer] UNRESPONSIVE — main thread is blocked');
        logCrash('unresponsive', {});
        unresponsiveLogged = true;
    });
    win.webContents.on('responsive', () => {
        console.log('[renderer] responsive again');
        if (unresponsiveLogged) { unresponsiveLogged = false; logCrash('responsive', {}); }
    });

    // ---- 1.6.9：自動儲存 ----
    win.webContents.on('did-finish-load', () => {
        let url = '';
        try { url = win.webContents.getURL(); } catch (e) { return; }
        if (!/^http:\/\/127\.0\.0\.1:\d+\/index\.html/.test(url)) return;
        startupDone = true;
        autosaveTickBusy = false;
    });
    // 每 3 分鐘請頁面存一次（有變更才存、手動存檔中跳過、作品執行中延後一輪，判斷都在頁面的 __autosaveTick）。
    const autosaveTimer = setInterval(() => {
        if (exiting || autosaveClosed || autosaveTickBusy) return;
        let wc;
        try {
            if (win.isDestroyed()) return;
            wc = win.webContents;
            if (wc.isDestroyed() || wc.isCrashed() || wc.isLoading()) return;
        } catch (e) { return; }
        if (!getAutosaveDir()) return;
        autosaveTickBusy = true;
        const release = setTimeout(() => { autosaveTickBusy = false; }, 10 * 60 * 1000);   // 頁面卡死時不要永遠佔著
        let p;
        try {
            p = wc.executeJavaScript('window.__autosaveTick?window.__autosaveTick(' + JSON.stringify(AUTOSAVE_TOKEN) + '):"no-fn"', true);
        } catch (e) { p = Promise.reject(e); }
        p.catch(() => {}).then(() => { clearTimeout(release); autosaveTickBusy = false; });
    }, AUTOSAVE_MS);
    win.on('closed', () => { clearInterval(autosaveTimer); });
    // Forward camera/model-relevant renderer console output to the terminal so
    // webcam issues can be diagnosed without opening DevTools. Filtered to avoid
    // Scratch's normal log spam.
    win.webContents.on('console-message', (event, level, message) => {
        if (/camBootstrap|getUserMedia|NotReadable|NotAllowed|OverConstrained|TrackStart|AbortError|mediaDevices|webgl|tfjs|tensor|facemesh|blazeface|camera|video element|loaded data/i.test(message)) {
            console.log('[renderer]', message);
        }
    });

    win.loadURL(`http://127.0.0.1:${port}/index.html`);
    mainWindow = win;
    if (STARTUP_PROJECT) win.webContents.once('did-finish-load', () => { openProjectInWindow(win, STARTUP_PROJECT); });

    win.webContents.once('did-finish-load', closeSplash);
    setTimeout(closeSplash, 20000);

    // Use 'close' (fires immediately on X click) instead of 'closed' (waits for
    // window destruction, which hangs if the renderer is stuck in an inference loop).
    //
    // Camera release on close — GRACEFUL.
    //
    // A normal browser releases a closing tab's webcam cleanly and never leaves
    // the device broken. Our app force-killed the process (app.exit(0)), which
    // skips that teardown and, on some USB cameras, leaves the device in a
    // no-frames state after a couple of open/close cycles. So instead of killing
    // immediately we: (1) stop the tracks, (2) navigate to about:blank, and
    // (3) WAIT for that blank page to finish loading. Loading blank discards the
    // previous document — its ml5/tfjs loop AND its camera stream — the same
    // graceful way a closing tab does, letting Chromium hand the device back to
    // Windows properly. Only then do we exit. A watchdog still force-exits if the
    // renderer is so wedged the navigation never completes.
    let asking = false;
    win.on('close', (event) => {
        if (process.platform === 'darwin') return;
        if (exiting) return;            // second 'close' after our app.exit — let it through
        event.preventDefault();
        if (asking) return;             // 對話框已經開著，再按一次 × 不重複問
        asking = true;
        askBeforeClose(win).then((ok) => {
            if (!ok) { asking = false; return; }
            // 1.6.8：確認關閉後，若作品還在打包或檔案還沒寫完，等寫完才真的結束。
            // asking 不放開：等待期間再按 × 不重問（頁面內確認框與系統對話框兩條路都走這裡）。
            waitForSaving(win).then((why) => {
                // 1.6.9：結束流程開始後不再收自動儲存
                autosaveClosed = true;
                gracefulExit(why);
            });
        });
    });

    // 關閉前提醒存檔（1.6.5）。頁面有 window.__askClose（patch-165 的頁面內對話框）就用它，
    // 不用原生對話框：原生 alert/confirm 關掉後 Electron 的輸入框會打不了字。
    // 頁面 1.5 秒內沒回應（推論迴圈卡死）就改用系統對話框，免得永遠關不掉；
    // 頁面還沒載入 Scratch（沒有作品可存）就直接關。
    function askBeforeClose(w) {
        try { if (w.isMinimized()) w.restore(); w.focus(); } catch (e) { /* ignore */ }
        const ping = w.webContents.executeJavaScript('typeof window.__askClose', true);
        const timeout = new Promise(resolve => setTimeout(() => resolve('timeout'), 1500));
        return Promise.race([ping, timeout]).catch(() => 'error').then((kind) => {
            if (kind === 'function') {
                return w.webContents.executeJavaScript('window.__askClose()', true)
                    .then(v => v === true, () => true);
            }
            if (kind === 'timeout') {
                const r = dialog.showMessageBoxSync(w, {
                    type: 'warning',
                    title: 'Scratch',
                    message: '確定要關閉 Scratch 嗎？',
                    detail: '程式目前沒有回應。關閉前請確認作品與 ML2Scratch 學習資料都已存好；沒有存的內容，關閉後就找不回來了。',
                    buttons: ['回去存檔', '已存好，關閉'],
                    defaultId: 0,
                    cancelId: 0,
                    noLink: true,
                });
                return r === 1;
            }
            return true;
        });
    }

    function gracefulExit(why) {
        if (exiting) return;
        exiting = true;

        console.log('[close] window closing — graceful camera release');
        const hardExit = () => { try { app.exit(0); } catch (e) { /* already exiting */ } };
        let finished = false;
        const finish = (ms) => { if (finished) return; finished = true; setTimeout(hardExit, ms); };

        const watchdog = setTimeout(() => {
            console.log('[close] WATCHDOG (blank never loaded) — force exit');
            finish(0);
        }, why === 'page dead' ? 1000 : 3000);   // 頁面已死（waitForSaving 判定）：about:blank 不會載完，不必等滿 3 秒

        win.webContents.once('did-finish-load', () => {
            clearTimeout(watchdog);
            console.log('[close] about:blank loaded — camera released gracefully, exiting');
            finish(300);
        });

        win.webContents
            .executeJavaScript('window.__stopAllCameras ? window.__stopAllCameras() : 0', true)
            .then((stopped) => { console.log('[close] stopped tracks =', stopped); })
            .catch((err) => { console.log('[close] stop failed:', err && err.message); })
            .then(() => {
                try {
                    win.webContents.loadURL('about:blank');
                } catch (e) {
                    clearTimeout(watchdog);
                    console.log('[close] loadURL(about:blank) threw:', e && e.message);
                    finish(0);
                }
            });
    }
}

// ---- 1.6.8：存檔中關閉程式要等檔案寫完 ----
// pendingDownloads：will-download 進來 +1、該下載 done（完成／取消／中斷）-1；finishedDownloads 累計 done 次數。
// waitForSaving：每 300ms 問頁面 window.__saving（patch-168 的存檔旗標）。
//  - 從頭到尾沒看過存檔（一般關閉）：連續兩次「沒在打包且沒有下載在寫」就放行（約 0.3 秒）。
//  - 看過 __saving 為 true：它變 false 之後最多再等 3 秒讓 will-download 進來（打包完到交給下載有空檔）；
//    下載進來了就等它 done，再連續兩次空閒才放行。
//  - 頁面連續 3 秒沒回應、沒有下載在寫、也沒看過它在存檔 → 當成頁面已死，直接放行（resolve 'page dead'）。
//    看過它在存檔的，沒回應當成還在打包，繼續等。
//  - 最長等 125 秒（頁面自己的保險是 120 秒）；到期時還有下載沒 done（系統存檔視窗開著、檔案在寫）
//    就繼續等到 done，另設 10 分鐘總上限防呆。
let pendingDownloads = 0;
let finishedDownloads = 0;
const SAVE_POLL_MS = 300;
const SAVE_ANSWER_MS = 1000;
const SAVE_DEAD_MS = 3000;
const SAVE_HANDOFF_MS = 3000;
const SAVE_WAIT_MAX_MS = 125000;
const SAVE_WAIT_HARD_MAX_MS = 600000;
function waitForSaving(w) {
    return new Promise((resolve) => {
        const t0 = Date.now();
        let idle = 0;
        let done = false;
        let capped = false;
        let sawSaving = false;      // 這次等待中看過 __saving 為 true
        let sawDownload = false;    // 最近一次打包之後看過下載（在寫或已 done）
        let finishedBase = finishedDownloads;
        let packedAt = null;        // 打包完（__saving 變 false）的時間，null＝還沒
        let silentSince = null;     // 頁面開始不回應的時間，null＝有回應
        const fin = (why) => {
            if (done) return;
            done = true;
            clearTimeout(cap);
            clearTimeout(hardCap);
            console.log('[close] save wait over (' + why + ') after ' + (Date.now() - t0) + 'ms');
            resolve(why);
        };
        const cap = setTimeout(() => {
            capped = true;
            if (pendingDownloads === 0) fin('max wait');
        }, SAVE_WAIT_MAX_MS);
        const hardCap = setTimeout(() => fin('hard max wait'), SAVE_WAIT_HARD_MAX_MS);
        const tick = () => {
            if (done) return;
            if (capped && pendingDownloads === 0) return fin('max wait, download done');
            let wc = null;
            try { if (!w.isDestroyed()) wc = w.webContents; } catch (e) { /* 視窗沒了 */ }
            if (!wc || wc.isDestroyed() || wc.isCrashed()) return fin('no page');
            let answered = false;
            const next = (saving, timedOut) => {
                if (answered || done) return;
                answered = true;
                clearTimeout(slow);
                // 逾時已經等了 1 秒，馬上再問；其餘隔 300ms
                const again = () => { setTimeout(tick, timedOut ? 0 : SAVE_POLL_MS); };
                if (saving === 'busy') {
                    idle = 0;
                    if (silentSince === null) silentSince = Date.now() - (timedOut ? SAVE_ANSWER_MS : 0);
                    if (!sawSaving && pendingDownloads === 0 && Date.now() - silentSince >= SAVE_DEAD_MS) return fin('page dead');
                    return again();
                }
                silentSince = null;
                if (saving === true) {
                    sawSaving = true; sawDownload = false; finishedBase = finishedDownloads; packedAt = null;
                    idle = 0;
                    return again();
                }
                if (pendingDownloads > 0) { sawDownload = true; idle = 0; return again(); }
                if (finishedDownloads !== finishedBase) sawDownload = true;
                if (sawSaving && !sawDownload) {
                    if (packedAt === null) packedAt = Date.now();
                    if (Date.now() - packedAt < SAVE_HANDOFF_MS) { idle = 0; return again(); }
                }
                idle++;
                if (idle >= 2) return fin('idle');
                again();
            };
            const slow = setTimeout(() => next('busy', true), SAVE_ANSWER_MS);
            let p;
            try { p = wc.executeJavaScript('!!window.__saving', true); } catch (e) { p = Promise.reject(e); }
            p.then((v) => next(v === true), () => next('busy'));
        };
        tick();
    });
}

// Redirect remote CDN fetches to bundled local copies. Required for offline
// competition use. Each entry maps a remote URL prefix to a local one served
// by the in-process static server. Order matters only for human readability;
// Electron matches each request against the registered URL patterns.
function setupModelInterceptor(port) {
    const localBase = `http://127.0.0.1:${port}`;
    const redirects = [
        // ml2scratch / ml5 FeatureExtractor → bundled MobileNet
        ['https://storage.googleapis.com/tfjs-models/tfjs/mobilenet_v1_0.25_224/',
         `${localBase}/models/mobilenet_v1_0.25_224/`],

        // tm2scratch dynamically loads ml5.min.js via <script src=...> at extension init
        ['https://stretch3.github.io/ml5-library/',
         `${localBase}/cdn/stretch3/ml5-library/`],

        // tmpose2scratch dynamically loads tfjs@1.3.1 + @teachablemachine/pose
        ['https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@1.3.1/dist/',
         `${localBase}/cdn/tfjs/1.3.1/`],
        ['https://cdn.jsdelivr.net/npm/@teachablemachine/pose@0.8/dist/',
         `${localBase}/cdn/tm-pose/0.8/`],

        // TensorFlow Hub (tfhub.dev) was sunset in 2024 and all tfjs-models
        // were migrated to Kaggle Models. Newer @tensorflow-models/handpose,
        // @tensorflow-models/facemesh, and ml5's featureExtractor all fetch
        // directly from www.kaggle.com/models/<vendor>/<model>/tfJs/<variant>/<version>/.
        // On a live network the tfhub.dev URLs in older bundles still work
        // because tfhub returns 302 → kaggle; offline the final fetch fails.
        // Mirror the whole Kaggle models tree to a local directory and the
        // tfjs-converter `?tfjs-format=file&tfhub-redirect=true` query is
        // stripped automatically by the static server.
        ['https://www.kaggle.com/models/',
         `${localBase}/cdn/kaggle/models/`],

        // Legacy fallthroughs kept for ml5 0.5-era extensions that still hit
        // the old tfhub.dev URLs without going through Kaggle.
        ['https://tfhub.dev/mediapipe/tfjs-model/handdetector/1/default/1/',
         `${localBase}/cdn/tfhub/handdetector/`],
        ['https://tfhub.dev/mediapipe/tfjs-model/handskeleton/1/default/1/',
         `${localBase}/cdn/tfhub/handskeleton/`],
        ['https://tfhub.dev/tensorflow/tfjs-model/blazeface/1/default/1/',
         `${localBase}/cdn/tfhub/blazeface/`],
        ['https://tfhub.dev/mediapipe/tfjs-model/facemesh/1/default/1/',
         `${localBase}/cdn/tfhub/facemesh/`],

        // Experimental builds run ML2Scratch on MobileNet v1-0.5 features; the
        // graph model is fetched from this tfhub URL (fromTFHub appends
        // /model.json?tfjs-format=file; the static server strips the query).
        // v2 was tried and rejected: ml5's bundled tfjs 1.7 freezes the main
        // thread for minutes compiling the v2 graph's shaders on first infer.
        ['https://tfhub.dev/google/imagenet/mobilenet_v1_050_224/classification/1/',
         `${localBase}/cdn/alt-models/mobilenet-v1-050/`],

        // ml5's featureExtractor tries tfhub.dev/google/imagenet/... FIRST and
        // only falls back to kaggle.com on failure. Online the tfhub URL 302s
        // to kaggle so it works; offline the first fetch fails before the
        // fallback can run. Point this directly at the same local Kaggle
        // mirror so we skip the wasted timeout on the dead URL.
        ['https://tfhub.dev/google/imagenet/mobilenet_v1_025_224/classification/1/',
         `${localBase}/cdn/kaggle/models/google/mobilenet-v1/tfJs/025-224-classification/1/`],

        // TMPose2Scratch's @teachablemachine/pose library runs PoseNet as the
        // first stage (keypoint extraction) before the per-pose classifier.
        // PoseNet bundles haven't been migrated to Kaggle yet — they still
        // live on storage.googleapis.com. Mirror the whole posenet tree so
        // any variant (mobilenet/resnet50, different multipliers/strides)
        // works without per-file rules.
        ['https://storage.googleapis.com/tfjs-models/savedmodel/posenet/',
         `${localBase}/cdn/posenet/`],

        // Default sample Teachable Machine models hard-coded into the TM blocks.
        // Without these redirects, a student who drops in TM2Scratch / TMPose2Scratch
        // / TM sound block and hits run while offline gets a silent fetch failure
        // ("Failed to fetch model.json"). Bundle each sample's model.json /
        // metadata.json / weights.bin under app/cdn/tm-samples/<id>/.
        ['https://teachablemachine.withgoogle.com/models/0rX_3hoH/',
         `${localBase}/cdn/tm-samples/0rX_3hoH/`],
        ['https://teachablemachine.withgoogle.com/models/aqQcgCOtq/',
         `${localBase}/cdn/tm-samples/aqQcgCOtq/`],
        ['https://teachablemachine.withgoogle.com/models/xP0spGSB/',
         `${localBase}/cdn/tm-samples/xP0spGSB/`],
    ];

    // CRITICAL: Electron's webRequest.onBeforeRequest only keeps ONE listener
    // per session — calling it in a loop silently overwrites the previous
    // registration, leaving only the last rule active.
    //
    // We also use the wide-net filter '*://*/*' instead of per-rule URL patterns.
    // Electron's URL pattern matcher has subtle issues with query strings on
    // specific-path patterns; matching everything and dispatching internally is
    // both more robust and much easier to debug (every request is observable).
    console.log(`[interceptor] registered ${redirects.length} redirect rules`);
    session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['*://*/*'] },
        (details, callback) => {
            const urlNoQuery = details.url.split('?')[0];

            // Skip our own static server — these are the local files we're
            // redirecting TO, not requests we want to redirect.
            if (urlNoQuery.startsWith('http://127.0.0.1:')) {
                callback({});
                return;
            }

            // Scratch sample-library assets (sprite/backdrop costumes + sounds).
            // The CDN URL is
            //   https://(cdn.)assets.scratch.mit.edu/internalapi/asset/<md5>.<ext>/get/
            // while our bundled copy is just static/assets/<md5>.<ext> (no /get/),
            // so a plain prefix-replace would leave a trailing /get/ and 404.
            // Match and rewrite specially. Without this, adding a library sprite/
            // backdrop or playing a library sound fails offline (grey costume /
            // "Failed to load sound").
            const scratchAsset = urlNoQuery.match(
                /^https?:\/\/(?:cdn\.)?assets\.scratch\.mit\.edu\/internalapi\/asset\/([0-9a-f]{32}\.[a-z0-9]+)\/get\/?$/i
            );
            if (scratchAsset) {
                const target = `${localBase}/static/assets/${scratchAsset[1]}`;
                console.log(`[interceptor] asset ${scratchAsset[1]} -> local`);
                callback({ redirectURL: target });
                return;
            }

            for (const [remotePrefix, localPrefix] of redirects) {
                if (urlNoQuery.startsWith(remotePrefix)) {
                    const tail = urlNoQuery.slice(remotePrefix.length);
                    const target = localPrefix + tail;
                    console.log(`[interceptor] ${urlNoQuery} -> ${target}`);
                    callback({ redirectURL: target });
                    return;
                }
            }

            // External URL with no rule — let it through. Will fail offline.
            // Log so we can see what's leaking past the redirect table.
            console.warn(`[interceptor] passthrough ${urlNoQuery}`);
            callback({});
        }
    );

    // Note: user-provided Teachable Machine model URLs (the per-export
    // https://teachablemachine.withgoogle.com/models/XXXXXXXX/ URLs) are NOT
    // intercepted statically. Students should place exported TM model folders
    // under app/user-models/<name>/ and enter http://127.0.0.1:<port>/user-models/<name>/
    // into the Scratch block. Three sample models ship under user-models/.
}

// 1.6.9：GPU 等子程序結束只記錄（Chromium 會自己重啟 GPU 程序）
app.on('child-process-gone', (event, details) => {
    console.error('[child-process-gone]', details);
    logCrash('child-process-gone', details);
});

app.whenReady().then(async () => {
    const allowed = (permission) =>
        permission === 'media' ||
        permission === 'camera' ||
        permission === 'microphone' ||
        permission === 'mediaKeySystem';

    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
        callback(allowed(permission));
    });
    session.defaultSession.setPermissionCheckHandler((webContents, permission, origin) => {
        return allowed(permission);
    });

    // 下載的檔案（作品 .sb3、ML2Scratch 學習資料 .json…）真的寫完後，通知頁面顯示「已儲存」提示
    // （1.6.7 起頁面有 window.__saveDone；舊 bundle 沒有就什麼都不做）。
    // SCRATCH_E2E_DOWNLOAD_DIR：自動化測試用，直接存到該資料夾，不跳系統存檔視窗。
    session.defaultSession.on('will-download', (event, item, webContents) => {
        const e2eDir = process.env.SCRATCH_E2E_DOWNLOAD_DIR;
        if (e2eDir) item.setSavePath(path.join(e2eDir, item.getFilename()));
        pendingDownloads++;
        item.once('done', (ev, state) => {
            pendingDownloads = Math.max(0, pendingDownloads - 1);
            finishedDownloads++;
            try {
                if (!webContents || webContents.isDestroyed()) return;
                const name = path.basename(item.getSavePath() || item.getFilename() || '');
                webContents.executeJavaScript('window.__saveDone&&window.__saveDone(' + JSON.stringify(state) + ',' + JSON.stringify(name) + '),1', true).catch(() => {});
            } catch (err) { /* 提示失敗不影響存檔 */ }
        });
    });

    const splash = createLoadingSplash();

    const appRoot = path.join(__dirname, 'app');
    activeOverlay = UpdateCheck.scanOverlays({
        overlayRoot: getOverlayRoot(),
        baseVersion: app.getVersion(),
        publicKeyPem: Overlay.UPDATE_PUBLIC_KEY_PEM,
    });
    // 1.6.9：上一次留下的自動儲存檔先改名保留（autosave-prev-*，只留最近 3 組），這次的自動儲存不會蓋掉它。
    // 只在程式啟動時做一次；頁面重新整理不做。
    try {
        const dir = getAutosaveDir();
        if (dir) { const r = AutosaveStore.rotateOnStartup(dir); console.log('[autosave] rotated', r.rotated, 'removed', r.removed); }
    } catch (e) { /* 輪替失敗不影響啟動 */ }
    serverInstance = await startStaticServer(appRoot, activeOverlay);
    console.log(`[static-server] listening on http://127.0.0.1:${serverInstance.port}`);

    setupModelInterceptor(serverInstance.port);

    createWindow(serverInstance.port, splash);
    scheduleUpdateCheck();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow(serverInstance.port);
    });
}).catch((err) => {
    // 1.6.9：啟動流程本身失敗（例如內建伺服器起不來）——原本是沒人接的 rejection，畫面停在載入卡片。
    // 現在記錄、照 Electron 錯誤框的樣子顯示出來，然後結束。
    const text = describeError(err);
    try { console.error('[startup] failed:', text); } catch (e) { /* ignore */ }
    logCrash('startup-failed', { reason: text });
    try { dialog.showErrorBox('A JavaScript error occurred in the main process', 'Startup failed:\n' + text); } catch (e) { /* ignore */ }
    app.exit(1);
});

app.on('window-all-closed', () => {
    // server.close() alone hangs forever while HTTP keep-alive sockets from the
    // renderer are still open — main process never quits and X requires Task Manager
    // to kill. closeAllConnections forces those sockets shut so close() resolves.
    if (serverInstance && serverInstance.server) {
        if (typeof serverInstance.server.closeAllConnections === 'function') {
            serverInstance.server.closeAllConnections();
        }
        serverInstance.server.close();
    }
    // app.quit() runs the graceful shutdown chain (before-quit/will-quit/etc.) and
    // waits for renderers to acknowledge. ml5/tfjs holds a WebGL inference loop with
    // no exit hook, so the renderer never finishes shutting down — app.quit() hangs
    // forever once ML2Scratch has been touched. app.exit(0) skips graceful chain
    // and kills the process tree immediately. Safe here: no main-process state to flush.
    if (process.platform !== 'darwin') app.exit(0);
});
