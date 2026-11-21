/*
 * electron-builder 的 afterPack：把 exe 裡的 Electron fuse 設成比賽用的安全值。
 * 2026-11-19 實測：`--inspect-brk` 可接上主程序除錯器，把比賽版改成教學版（_handoff/logs/accept-170n.md 第四節）。
 * 比賽版與教學版都套用（同一個建置流程，教學版也不需要這些入口）。
 */
'use strict';
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function flipCompetitionFuses(context) {
    if (context.electronPlatformName !== 'win32') return;
    const exe = path.join(context.appOutDir, context.packager.appInfo.productFilename + '.exe');
    await flipFuses(exe, {
        version: FuseVersion.V1,
        [FuseV1Options.RunAsNode]: false,                             // ELECTRON_RUN_AS_NODE 無效
        [FuseV1Options.EnableNodeCliInspectArguments]: false,         // --inspect／--inspect-brk 無效
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,  // NODE_OPTIONS 無效
        [FuseV1Options.OnlyLoadAppFromAsar]: true,                    // 只從 app.asar 載入，旁邊放 app 資料夾無效
    });
    console.log('  • fuses 已設定  ' + exe);
};
