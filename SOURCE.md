# Corresponding source / 對應原始碼說明

This file describes how the released executables relate to the files in this repository, what is
included, what is only referenced, and what is not yet confirmed.

本文件說明發布的執行檔與本倉庫檔案的對應關係：哪些在倉庫裡、哪些只列出來源、哪些還沒確認。
標「未確認 / unconfirmed」的地方表示目前沒有可引用的出處，沒有另外推測。

## 1. Overview / 概要

**EN.** The application is an Electron shell (`main.js`, `preload.js`, `update-check.js`, `autosave-store.js`, `crash-log.js`, `competition-guard.js`, `unpacked-files.js`, `open-project.js`)
around a web bundle (`app/`). The main bundle `app/lib.min.js` is a webpack build of scratch-gui with the
Stretch3 AI extensions compiled in. Release bundles are not built from source each time: they are produced
by applying the patch scripts `patch-*.js` to base bundles kept in `backups/`.

**中文。** 程式是 Electron 外殼（`main.js`、`preload.js`、`update-check.js`、`autosave-store.js`、`crash-log.js`、`competition-guard.js`、`unpacked-files.js`, `open-project.js`）加上網頁 bundle（`app/`）。
主 bundle `app/lib.min.js` 是 scratch-gui 連同 Stretch3 AI 擴充一起用 webpack 編出來的。各釋出版的 bundle
不是每次從原始碼重編，而是用 `patch-*.js` 對 `backups/` 裡的基底 bundle 做修補產生。

## 2. Upstream base / 上游基底

| Component 元件 | Version / commit 版本 | Upstream 上游 |
|---|---|---|
| scratch-gui | 3.6.18, commit `13aa69ebe6c5e3e960f985bb5abcb65c1610bcc4` (2024-03-12) | https://github.com/scratchfoundation/scratch-gui |
| scratch-vm | 3.0.0 (npm) | https://github.com/scratchfoundation/scratch-vm |
| ML2Scratch | `1747c6a7930fbdf9eb3a63244c86daebce3ca83f` (2025-05-02) | https://github.com/champierre/ml2scratch |
| Facemesh2Scratch | `e958e201da42f9201e171d468b67294fe5fd5994` (2025-01-10) | https://github.com/champierre/facemesh2scratch |
| Handpose2Scratch | `8d70fa3ead209b47b6c778629594a78f04fd73b7` (2025-10-01) | https://github.com/champierre/handpose2scratch |
| TM2Scratch | `d018790a8afbb2bfc793ea6b8b5ef4b4e5abbd1e` (2026-03-05) | https://github.com/champierre/tm2scratch |
| TMPose2Scratch | `2b14da353f456fa132ffd3092049ce86394132c1` (2024-11-29) | https://github.com/champierre/tmpose2scratch |
| Speech2Scratch (not registered in the build / 未註冊進建置) | `b6d0f4ed9d349d620c0ccba74acf75e90505d09b` (2025-12-16) | https://github.com/champierre/speech2scratch |
| Stretch3 integration scripts 整合腳本 | unconfirmed / 未確認 | https://github.com/stretch3/stretch3.github.io |

Other npm dependencies of scratch-gui 3.6.18 are unmodified; versions are listed in `THIRD-PARTY-NOTICES.md`.
scratch-gui 3.6.18 的其他 npm 相依套件未修改，版本列在 `THIRD-PARTY-NOTICES.md`。

**EN.** The commits above are what the local source tree had checked out when this document was written.
Whether the base bundles in `backups/` were built from exactly these commits is unconfirmed (see section 8).

**中文。** 上表是撰寫本文件時本機原始碼樹簽出的 commit。`backups/` 的基底 bundle 是否正是由這些 commit 編出來，未確認（見第 8 節）。

## 3. Locally modified source files / 本專案改過的上游原始檔

These are in `upstream-src/`. Everything else in the source tree is unmodified upstream.
這些檔在 `upstream-src/`；原始碼樹的其餘部分是未修改的上游內容。

| File 檔案 | What it is 內容 |
|---|---|
| `upstream-src/scratch-gui/src/containers/extension-library.jsx` | scratch-gui 3.6.18 的檔，加上擴充翻譯表的載入（`translationMap`） |
| `upstream-src/scratch-gui/src/lib/libraries/extensions/index.jsx` | 擴充清單：加入 ML2Scratch／Handpose2Scratch／Facemesh2Scratch 三個項目並刪減不用的項目 |
| `upstream-src/diffs/scratch-gui-3.6.18-local.diff` | 上面兩個檔相對於 commit 13aa69e 的 diff |
| `upstream-src/scratch-vm/src/extension-support/extension-manager.js` | scratch-vm 3.0.0 的檔，加上各擴充的 `builtinExtensions[...]` 註冊行 |
| `upstream-src/scratch-vm/src/extensions/scratch3_ml2scratch/index.js` | 建置時實際編譯的檔（上游＋本專案修改） |
| `upstream-src/scratch-vm/src/extensions/scratch3_facemesh2scratch/index.js` | 同上 |
| `upstream-src/scratch-vm/src/extensions/scratch3_handpose2scratch/index.js` | 同上 |
| `upstream-src/scratch-vm/src/extensions/scratch3_tmpose2scratch/index.js` | 同上 |
| `upstream-src/scratch-vm/src/extensions/scratch3_tm2scratch/index.js` | 與上游 commit 相同（未修改），放在這裡只是為了完整 |
| `upstream-src/scratch-vm/src/extensions/scratch3_speech2scratch/index.js` | 與上游 commit 相同（未修改）；未註冊進建置 |
| `upstream-src/diffs/ml2scratch.diff`、`facemesh2scratch.diff`、`handpose2scratch.diff`、`tmpose2scratch.diff` | 各擴充的 `index.js` 相對於第 2 節固定 commit 的 diff |

**EN.** The extension icons (`src/lib/libraries/extensions/<id>/<id>.png`, `<id>-small.png`) are copied
unmodified from each extension repository by its `install.sh` and are not duplicated here.
The modifications include Traditional Chinese block text, waiting for camera frames before starting
a model, and camera re-attachment after the camera is turned off and on.

**中文。** 擴充圖示（`src/lib/libraries/extensions/<id>/<id>.png`、`<id>-small.png`）由各擴充倉庫的 `install.sh`
原樣複製，這裡不重複收錄。修改內容包括：積木的繁體中文文字、啟動模型前先等攝影機有畫面、
攝影機關閉再開啟後重新接上。

## 4. Bundles in this repository / 倉庫裡的 bundle

| File 檔案 | Bytes | MD5 | SHA-256 | Role 用途 |
|---|---|---|---|---|
| `backups/lib.min.js.bak-pre143` | 22,940,956 | `69ec47573c1e94e7a240f837f121e47f` | `a18e3eeb51b6532b80b886917b6f6eb7fb590cd9345a637c1be9065098df9984` | 基底 bundle（1.4.2），`patch-142d.js` 的輸入之一 |
| `backups/lib.min.js.bak-pre142b` | 22,945,035 | `d37d0dcf9a985dc5317a570a43978ab8` | `3ff0f0b62a6b991ee262c1554340a7eed509709df9fca749889d4aaedf574fca` | 1.4.7 bundle，`patch-142d.js` 從這裡取出攝影機修補 |
| `backups/lib.min.js.bak-147-micfix` | 22,945,081 | `bf8f9d325472ae55a6612b58d8c80041` | `4d5376539b30638046e5eebd4b1e650dde693aa01bdbb87cd847dbe510a22fac` | 工作樹的基準；與倉庫裡的 `app/lib.min.js` 相同 |
| `app/lib.min.js` (as committed 倉庫裡的版本) | 22,945,081 | `bf8f9d325472ae55a6612b58d8c80041` | 同上 | 建置後還原用的基準，不是釋出版 |
| output of `node patch-169.js` (1.6.9／1.7.0 bundle，不在倉庫裡，可重新產生) | — | `650aa14e84ec99adfc9cb289ced92564` | — | 1.6.9 與 1.7.0 釋出版 bundle（兩版用同一份） |
| output of `node patch-171.js` (1.7.1 bundle，不在倉庫裡，可重新產生) | — | `49ff00c4dca0cca7ff095dd09438d3b6` | — | 1.7.1 釋出版 bundle |
| output of `node patch-172.js` (1.7.2 bundle，不在倉庫裡，可重新產生) | — | `dac88f3394f6c4d223ff80958ef3c980` | — | 1.7.2 釋出版 bundle |
| output of `node patch-173.js` (1.7.3 bundle，不在倉庫裡，可重新產生) | — | `bdd3b579c42a1fb525643b4e705ca7bf` | — | 1.7.3 釋出版 bundle |
| output of `node patch-174.js` (1.7.4 bundle，不在倉庫裡，可重新產生) | — | `627861c7cdb72caa1ae8672de2ae9bcb` | — | 1.7.4 釋出版 bundle |
| output of `node patch-175.js` (1.7.5 bundle，不在倉庫裡，可重新產生) | — | `bfc99b2fbcc929d6171676532b547dd6` | — | 1.7.5 釋出版 bundle |
| output of `node patch-176.js` (1.7.6 bundle，不在倉庫裡，可重新產生) | — | `043d8d06bb0b0d22721e447ce0d5ecf5` | — | 1.7.6 釋出版 bundle |
| output of `node patch-177.js` (1.7.7 bundle，不在倉庫裡，可重新產生) | — | `195c0ca351cd27f0ff876352d3d0b55a` | — | 1.7.7 第一次建置的 bundle（沒有 patch-178 的修正） |
| output of `node patch-178.js` (1.7.7 bundle，不在倉庫裡，可重新產生) | — | `48f79e3c4a108c034c90edbb827a9a53` | — | 1.7.7 釋出版 bundle |

**EN.** The base bundles are compiled, minified webpack output. They are included so that the release
bundles can be regenerated; they are not the preferred form for modification of the upstream code.
How `bak-pre142b` was produced from the 1.4.2 line is not documented in this repository (unconfirmed).

**中文。** 基底 bundle 是編譯、壓縮過的 webpack 產物；放進倉庫是為了讓別人能重新產生釋出版 bundle，
它們不是修改上游程式碼的偏好形式。`bak-pre142b` 是怎麼從 1.4.2 那一線做出來的，本倉庫沒有紀錄（未確認）。

## 5. Patch chain / patch 鏈

Each script regenerates its predecessor's output first, then applies its own replacements. Every anchor
string must occur exactly once in the target or the script aborts without writing anything.
每支腳本先重新產生前一版的輸出，再套上自己的替換；每個錨點字串在目標裡必須恰好出現一次，否則腳本中止、不寫出任何檔。

```
backups/lib.min.js.bak-pre143  ─┐
backups/lib.min.js.bak-pre142b ─┴─> patch-142d.js  (1.4.2 + camera off/on fixes 攝影機修補)
                                      └─> patch-164.js  (HandLandmarker hand engine 手部引擎, 33 ms)
                                            └─> patch-165.js  (confirm dialogs 確認視窗)
                                                  └─> patch-167.js  (memory / stutter fixes 記憶體與卡頓)
                                                        └─> patch-168.js  (hand worker, save-wait, ML2 data fixes)
                                                              └─> patch-169.js  (.SB3 title, autosave)  = 1.6.9, 1.7.0
                                                                    └─> patch-171.js  (ML2 numeric labels 數字標籤)  = 1.7.1
                                                                          └─> patch-172.js  (ML2 label count, timer 標籤數量、計時器)  = 1.7.2
                                                                                └─> patch-173.js  (ML2 project reset, menu wording, open file 換專案重設、選單文字、開檔)  = 1.7.3
                                                                                      └─> patch-174.js  (ML2 label vote rule 取標籤規則)  = 1.7.4
                                                                                            └─> patch-175.js  (ML2 reset label with no data 沒有資料時重置標籤)  = 1.7.5
                                                                                                └─> patch-176.js  (empty values in variables and lists 變數與清單的空值)  = 1.7.6
                                                                                                    └─> patch-177.js  (camera and ML2 hints 攝影機與 ML2 提示；wording in patch-177-text.js)  = 1.7.7 (first build)
                                                                                                        └─> patch-178.js  (ML2 graphics memory 連續學習的顯示卡記憶體；wording in patch-178-text.js)  = 1.7.7
```

Other lines / 其他線：舊實驗線、候選版與未發布實驗版的 patch 腳本不在本倉庫。

Regenerate and check the 1.7.7 bundle / 重新產生並核對 1.7.7 bundle
(for the first 1.7.7 build use `patch-177.js` and expect `195c0ca351cd27f0ff876352d3d0b55a`; for 1.7.6 use `patch-176.js` and expect `043d8d06bb0b0d22721e447ce0d5ecf5`; for 1.7.5 use `patch-175.js` and expect `bfc99b2fbcc929d6171676532b547dd6`; for 1.7.4 use `patch-174.js` and expect `627861c7cdb72caa1ae8672de2ae9bcb`; for 1.7.3 use `patch-173.js` and expect `bdd3b579c42a1fb525643b4e705ca7bf`; for 1.7.2 use `patch-172.js` and expect `dac88f3394f6c4d223ff80958ef3c980`; for 1.7.1 use `patch-171.js` and expect `49ff00c4dca0cca7ff095dd09438d3b6`; for 1.6.9／1.7.0 use `patch-169.js` and expect `650aa14e84ec99adfc9cb289ced92564` / 1.7.4 改用 `patch-174.js`，MD5 `627861c7cdb72caa1ae8672de2ae9bcb`；1.7.3 改用 `patch-173.js`，MD5 `bdd3b579c42a1fb525643b4e705ca7bf`；1.7.2 改用 `patch-172.js`，MD5 `dac88f3394f6c4d223ff80958ef3c980`；1.7.1 改用 `patch-171.js`，MD5 `49ff00c4dca0cca7ff095dd09438d3b6`；1.6.9／1.7.0 改用 `patch-169.js`，MD5 `650aa14e84ec99adfc9cb289ced92564`)：

```
node patch-178.js app\lib.min.js
certutil -hashfile app\lib.min.js MD5      (expect 48f79e3c4a108c034c90edbb827a9a53)
copy /Y backups\lib.min.js.bak-147-micfix app\lib.min.js      (restore the working tree 還原工作樹)
```

## 6. Runtime libraries, models and assets not in this repository / 不在倉庫裡的執行時函式庫、模型與素材

**EN.** `app/cdn/` (libraries and models that the extensions would otherwise download at run time) and
`app/static/` (the Scratch asset library and block media) are needed to run and to package the
application, but are not committed because of their size. `main.js` (`setupModelInterceptor`) redirects
the listed online URLs to these local copies. The "online URL" column is taken from that redirect table;
"unconfirmed" means the redirect table has no entry for the file and the original download location was
not recorded. The column "1.7.0" says whether the file is packaged into the 1.7.0 executables; 1.7.1 and 1.7.2 package the same files; 1.7.3 adds `open-project.js`; 1.7.4, 1.7.5, 1.7.6 and 1.7.7 package the same files as 1.7.3.

**中文。** `app/cdn/`（擴充原本在執行時才下載的函式庫與模型）與 `app/static/`（Scratch 素材庫與積木圖示）是執行與打包
所必需的，但因為體積沒有放進倉庫。`main.js` 的 `setupModelInterceptor` 把下表的線上網址轉向這些本機副本；
「線上網址」欄取自那張轉向表，「未確認」表示轉向表沒有這個檔的項目、當初的下載位置也沒有紀錄。
「1.7.0」欄表示該檔有沒有被打包進 1.7.0 執行檔；1.7.1、1.7.2 打包的檔相同；1.7.3 多一個 `open-project.js`；1.7.4、1.7.5、1.7.6、1.7.7 與 1.7.3 相同。

### 6.1 `app/cdn/`

| | Files 檔數 | Bytes | |
|---|---|---|---|
| Total 全部 | 86 | 180,505,114 | 172.1 MB |
| With an online URL in the redirect table 轉向表有線上網址 | 43 | 64,912,457 | 61.9 MB |
| Official source matched by SHA-256 (tasks-vision) 以 SHA-256 核對過官方來源 | 7 | 31,146,527 | 29.7 MB |
| Online URL unconfirmed 線上網址未確認 | 36 | 84,446,130 | 80.5 MB |
| Packaged into the 1.7.0 executables 打包進 1.7.0 執行檔 | 46 | 86,946,575 | 82.9 MB |

| Path under `app/` 路徑 | Bytes | SHA-256 | 1.7.0 | Online URL 線上網址 |
|---|---|---|---|---|
| `cdn/alt-models/hands/detector-full/group1-shard1of1.bin` | 2,264,316 | `42aa34ed1e4d66f40707e4ba8522620ee517093616624cf1cf1ea3a033380d46` | no | unconfirmed 未確認 |
| `cdn/alt-models/hands/detector-full/model.json` | 125,312 | `846fd959511d3a58501d2c975f0d265824aa2af8d96bfa7d434103b5176022f2` | no | unconfirmed 未確認 |
| `cdn/alt-models/hands/detector-lite/group1-shard1of1.bin` | 1,919,420 | `8ba46d2152f48320cdb8835854f53d469dc6a33933099ff89929755ca1a88d51` | no | unconfirmed 未確認 |
| `cdn/alt-models/hands/detector-lite/model.json` | 108,902 | `2de2e139e240169c9794c21676b8ca94da2bbc0146a3e0664133ce66e021b1a5` | no | unconfirmed 未確認 |
| `cdn/alt-models/hands/landmark-full/group1-shard1of2.bin` | 4,194,304 | `f39aafa43217644549dea77b85fc845e2139784b865e81ef4aa26828019dc58e` | no | unconfirmed 未確認 |
| `cdn/alt-models/hands/landmark-full/group1-shard2of2.bin` | 1,237,064 | `464523210c22f996b5cb9d8ea775d5077dd442ae3b87833944a2660b50ed2b25` | no | unconfirmed 未確認 |
| `cdn/alt-models/hands/landmark-full/model.json` | 80,978 | `63af90ae19c3b36e96be83d69e723a6b9312772ccc4cbb09a52a61c34a89aca5` | no | unconfirmed 未確認 |
| `cdn/alt-models/hands/landmark-lite/group1-shard1of1.bin` | 2,023,432 | `444bee1c7d6d330991bd3ce840a95d0c0afcc3a3fcec47c0c3b7f66a3f3533b0` | no | unconfirmed 未確認 |
| `cdn/alt-models/hands/landmark-lite/model.json` | 81,452 | `2d6bd4d3b34a684e96293ff71e31f9fbc1b4922e0a88d82184cb584055ff3783` | no | unconfirmed 未確認 |
| `cdn/alt-models/lib/hand-pose-detection.min.js` | 24,759 | `f17c3b67bfe4e958e5d5b34c7076015b07c53706a4609acc51dba4b050d7fe59` | no | unconfirmed 未確認 |
| `cdn/alt-models/lib/tf.min.js` | 1,469,843 | `300dfae273d20b4046f46a06d735688f03675a807561e9bcb5f664eb2f3d2831` | no | unconfirmed 未確認 |
| `cdn/alt-models/lib/tfjs-backend-wasm/tf-backend-wasm.min.js` | 149,861 | `691bbec0ef8b5a7f17f212e9c5d85832030f90d030b46e99acb4dea1fb16f009` | no | unconfirmed 未確認 |
| `cdn/alt-models/lib/tfjs-backend-wasm/tfjs-backend-wasm-simd.wasm` | 424,594 | `77ebb28a6d34f371dbbf2086b7f2de8994acd8ea5a3cf1fa24d2c26c840cac7b` | no | unconfirmed 未確認 |
| `cdn/alt-models/lib/tfjs-backend-wasm/tfjs-backend-wasm-threaded-simd.wasm` | 435,643 | `c052228d4bef185c27bbe59a9e029570c78bbb9f08b3cb46b597851650373de2` | no | unconfirmed 未確認 |
| `cdn/alt-models/lib/tfjs-backend-wasm/tfjs-backend-wasm.wasm` | 311,123 | `70a5d516060464e5269f01c74bac1772d6b8ab6cb612acf16b5cdaf61f78d892` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-efficientnet_b0/group1-shard1of2.bin` | 4,194,304 | `2f8a5afcae717372853825871c53ec5571ea1a42955e4ecb51e8b90944f01856` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-efficientnet_b0/group1-shard2of2.bin` | 3,779,472 | `adc3ba7a3b0d5874e892455e5a7aa51e428032bbc28612a5dc16c16c8a52d38f` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-efficientnet_b0/model.json` | 303,411 | `b27911fb6148327a02df92f149918c32f2a18e4e671412dc1e286f9f0e02dc43` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard10of12.bin` | 4,194,304 | `0755c4a9cdf608537a34cb4dc6c2b42086cc1e4638ea9320007700c046251c6e` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard11of12.bin` | 4,194,304 | `c9e361a212252ef641204861c600f9353c53c1b0d20c0feee2976edfdd6d96d4` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard12of12.bin` | 992,256 | `40366d23d5e06133fe4f9f49484a997fb730be0b65ea93cfbbcfdedb4ba3b4d3` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard1of12.bin` | 4,194,304 | `5e3e2f5bc6b39995fe95abb9ad3226d7e480e4acbfc934c27d8b9a50f58f2f31` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard2of12.bin` | 4,194,304 | `f70e84d22d0ed814e2edfc8625a7e3f5e21df5b57d4a11f21755cce707a64379` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard3of12.bin` | 4,194,304 | `cb2c4556a5db7b8f586bfecdb48509d595b8524c5c90a5797dceb6ed1d84d95c` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard4of12.bin` | 4,194,304 | `8a4e02cef97ee9311e2118432386243ee32616ac79fabf73c09745a0277f9919` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard5of12.bin` | 4,194,304 | `032811d5e71ce9d45e0b828827267c0f793632281e14daa71efdffe40a7d0003` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard6of12.bin` | 4,194,304 | `4c96044b539c4a36620e5f8c38979d17de83331e7899ad87d163fee06a6a2dfc` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard7of12.bin` | 4,194,304 | `593bc561f2ea42d186e46f2dc86da246f40b5122b09b7fffb28f152c48b2f919` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard8of12.bin` | 4,194,304 | `9195ca38b6fe0981861aa2e816568b687d646f0f0fcbe04168126cf197a4b21e` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/group1-shard9of12.bin` | 4,194,304 | `5b00dbbf5a21655e0cdbf31223a517f9fd5a72149e763f34d2db2eeb7763afdc` | no | unconfirmed 未確認 |
| `cdn/alt-models/ml2-resnet50v2/model.json` | 145,530 | `d134dc4020942eea94bd604771fbc00029c8ca8e861f8713de2f98f4395987d7` | no | unconfirmed 未確認 |
| `cdn/alt-models/mobilenet-v1-050/group1-shard1of2.bin` | 4,194,304 | `5d148d0c78f7811efac04cda0012bcd37cb7fbdc3a81df15ba81c2d1e06a52d0` | no | https://tfhub.dev/google/imagenet/mobilenet_v1_050_224/classification/1/group1-shard1of2.bin |
| `cdn/alt-models/mobilenet-v1-050/group1-shard2of2.bin` | 1,112,244 | `014a9e8c4c2e148d78dc673c6b061ca2d739e84115557799a6ad6506787799f8` | no | https://tfhub.dev/google/imagenet/mobilenet_v1_050_224/classification/1/group1-shard2of2.bin |
| `cdn/alt-models/mobilenet-v1-050/model.json` | 47,265 | `5992da2d208bb93a348164ccb970b368bab94a00428b44a4c75df2ca9f2b8513` | no | https://tfhub.dev/google/imagenet/mobilenet_v1_050_224/classification/1/model.json |
| `cdn/alt-models/mobilenet-v2-100/group1-shard1of4.bin` | 4,194,304 | `a37058241ca33e2427683001d5cc00a2164a41c07d7373b435594c0e7319dd68` | no | unconfirmed 未確認 |
| `cdn/alt-models/mobilenet-v2-100/group1-shard2of4.bin` | 4,194,304 | `8da74e0230284f5028a979d2bd652ec569943bcb19e45ff027a923e718e75d11` | no | unconfirmed 未確認 |
| `cdn/alt-models/mobilenet-v2-100/group1-shard3of4.bin` | 4,194,304 | `b7c206e89fb85fec5fe18a1bf5e0b4aa5d9c502636b60930bf1f1dae58ca9bd1` | no | unconfirmed 未確認 |
| `cdn/alt-models/mobilenet-v2-100/group1-shard4of4.bin` | 1,373,484 | `109deb891cb50db7dea8c70bfd2e37e0db38de9891f63a8d5f40633645f4017d` | no | unconfirmed 未確認 |
| `cdn/alt-models/mobilenet-v2-100/model.json` | 86,414 | `62c47d7f217d49a68528ea88d4bbbf1b09d0a13892eeff14b3e41ff6878de099` | no | unconfirmed 未確認 |
| `cdn/alt-models/tasks-vision/face_landmarker.task` | 3,758,596 | `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff` | no | https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task |
| `cdn/alt-models/tasks-vision/hand_landmarker.task` | 7,819,105 | `fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1` | yes | https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task |
| `cdn/alt-models/tasks-vision/vision_bundle.mjs` | 137,735 | `40f4123dfcd75cfa58add046919cc6f52fde66f009ff582997c09ba54c6ba27c` | yes | https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs |
| `cdn/alt-models/tasks-vision/wasm/vision_wasm_internal.js` | 204,284 | `4a97e2520ba506c680ecd6ba6acfb146888afa0e2746d57f205352bc6ebb82eb` | yes | https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm/vision_wasm_internal.js |
| `cdn/alt-models/tasks-vision/wasm/vision_wasm_internal.wasm` | 9,574,032 | `f00ec4731faa23b3e714d00e88d4d10e2df5c0a427d3a2b4ae6e3526fdd14ef7` | yes | https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm/vision_wasm_internal.wasm |
| `cdn/alt-models/tasks-vision/wasm/vision_wasm_nosimd_internal.js` | 204,137 | `927def7b465c51b86e4b3060f93646aca4e27121f4b8fc0483786e407ea9cf1f` | yes | https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm/vision_wasm_nosimd_internal.js |
| `cdn/alt-models/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm` | 9,448,638 | `3821ea9b1f7fb8c549ef2a064ef5c85750bf375c545a49fd6eea0df44a95f1f4` | yes | https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm/vision_wasm_nosimd_internal.wasm |
| `cdn/kaggle/models/google/blazeface/tfJs/default/1/group1-shard1of1.bin` | 401,768 | `60b481ab6c19352673cdb21e02e639f90883db1393ac52d07c7ea4e1e11cb2cd` | yes | https://www.kaggle.com/models/google/blazeface/tfJs/default/1/group1-shard1of1.bin |
| `cdn/kaggle/models/google/blazeface/tfJs/default/1/model.json` | 64,036 | `7b6bb6f35e5a7899232de51dda8bf514ef9664ca7ec58388c9fecc088c883b58` | yes | https://www.kaggle.com/models/google/blazeface/tfJs/default/1/model.json |
| `cdn/kaggle/models/google/mobilenet-v1/tfJs/025-224-classification/1/group1-shard1of1.bin` | 1,870,388 | `639c16be6dac70b2350586f503a379396807dcb2df840685bfafe6af2d8ec30f` | yes | https://www.kaggle.com/models/google/mobilenet-v1/tfJs/025-224-classification/1/group1-shard1of1.bin |
| `cdn/kaggle/models/google/mobilenet-v1/tfJs/025-224-classification/1/model.json` | 47,211 | `3bc53d90df1172878d0dbf11602a56d1725639682895ef6d3ee63a662b5138f7` | yes | https://www.kaggle.com/models/google/mobilenet-v1/tfJs/025-224-classification/1/model.json |
| `cdn/kaggle/models/mediapipe/facemesh/tfJs/default/1/group1-shard1of1.bin` | 2,955,780 | `f4a7075c1fff12ceafd2cd6fc000a464da90b1e0c35236971ed5bb3b343366cb` | yes | https://www.kaggle.com/models/mediapipe/facemesh/tfJs/default/1/group1-shard1of1.bin |
| `cdn/kaggle/models/mediapipe/facemesh/tfJs/default/1/model.json` | 93,029 | `c922985d95e101e7fe56576a9a00366c72d3fab3604ce371cc9d85394abda99c` | yes | https://www.kaggle.com/models/mediapipe/facemesh/tfJs/default/1/model.json |
| `cdn/kaggle/models/mediapipe/handdetector/tfJs/default/1/group1-shard1of2.bin` | 4,194,304 | `007a65e43836907709b136066443f279d336f13a530965a2005eb7eb79f30f4a` | yes | https://www.kaggle.com/models/mediapipe/handdetector/tfJs/default/1/group1-shard1of2.bin |
| `cdn/kaggle/models/mediapipe/handdetector/tfJs/default/1/group1-shard2of2.bin` | 2,836,760 | `0fc96525c4e7a3596d088ac3a6e9324f8f38691b27515f118411de593802cc7d` | yes | https://www.kaggle.com/models/mediapipe/handdetector/tfJs/default/1/group1-shard2of2.bin |
| `cdn/kaggle/models/mediapipe/handdetector/tfJs/default/1/model.json` | 276,339 | `f1a675f1832f3054e4698e34b8c42e4794b1154f351f17789e03bd72350e9407` | yes | https://www.kaggle.com/models/mediapipe/handdetector/tfJs/default/1/model.json |
| `cdn/kaggle/models/mediapipe/handskeleton/tfJs/default/1/anchors.json` | 244,739 | `2313768e67c799cbd715ebc18ceef32e87786f1e6ee5df9dab352bb82147ee83` | yes | https://www.kaggle.com/models/mediapipe/handskeleton/tfJs/default/1/anchors.json |
| `cdn/kaggle/models/mediapipe/handskeleton/tfJs/default/1/group1-shard1of2.bin` | 4,194,304 | `f7d29046066feecd4691c5b23f0ecaad46880ab17db861bada6aad7a9abc22dc` | yes | https://www.kaggle.com/models/mediapipe/handskeleton/tfJs/default/1/group1-shard1of2.bin |
| `cdn/kaggle/models/mediapipe/handskeleton/tfJs/default/1/group1-shard2of2.bin` | 1,307,976 | `f5bde06bf1c292edf605f4c29549aadb1f0c750f0cc1d0a360ba584b07adb84d` | yes | https://www.kaggle.com/models/mediapipe/handskeleton/tfJs/default/1/group1-shard2of2.bin |
| `cdn/kaggle/models/mediapipe/handskeleton/tfJs/default/1/model.json` | 276,576 | `759a0bc18afbbcc6deeecb3025b917ba07c6793ef223842abd87b0977d8a3e4b` | yes | https://www.kaggle.com/models/mediapipe/handskeleton/tfJs/default/1/model.json |
| `cdn/posenet/mobilenet/float/075/group1-shard1of2.bin` | 4,194,304 | `ce6afc62f89782d43139fab76c641b281a82dee2cd2759aa036c4b28aea16439` | yes | https://storage.googleapis.com/tfjs-models/savedmodel/posenet/mobilenet/float/075/group1-shard1of2.bin |
| `cdn/posenet/mobilenet/float/075/group1-shard2of2.bin` | 838,476 | `2a35b8cfb86eb50928931e03dc30c0972fdd375f148b177ee40676b81a17692d` | yes | https://storage.googleapis.com/tfjs-models/savedmodel/posenet/mobilenet/float/075/group1-shard2of2.bin |
| `cdn/posenet/mobilenet/float/075/model-stride16.json` | 49,720 | `dd63bf2d3b983e8c80020749f135164beda00a33374c8a7be230b9598f24f798` | yes | https://storage.googleapis.com/tfjs-models/savedmodel/posenet/mobilenet/float/075/model-stride16.json |
| `cdn/posenet/mobilenet/float/075/model-stride8.json` | 49,720 | `e9d76d67eb364b343c60195a89029d558d625c93323753c333a26ab0aa66128f` | yes | https://storage.googleapis.com/tfjs-models/savedmodel/posenet/mobilenet/float/075/model-stride8.json |
| `cdn/stretch3/ml5-library/ml5.min.js` | 3,308,114 | `e5bbd3df9655329e0496c69003001792d1eb30d126ffa36097c80778259f9cad` | yes | https://stretch3.github.io/ml5-library/ml5.min.js |
| `cdn/tfhub/blazeface/group1-shard1of1.bin` | 401,768 | `60b481ab6c19352673cdb21e02e639f90883db1393ac52d07c7ea4e1e11cb2cd` | yes | https://tfhub.dev/tensorflow/tfjs-model/blazeface/1/default/1/group1-shard1of1.bin |
| `cdn/tfhub/blazeface/model.json` | 64,036 | `7b6bb6f35e5a7899232de51dda8bf514ef9664ca7ec58388c9fecc088c883b58` | yes | https://tfhub.dev/tensorflow/tfjs-model/blazeface/1/default/1/model.json |
| `cdn/tfhub/facemesh/group1-shard1of1.bin` | 2,955,780 | `f4a7075c1fff12ceafd2cd6fc000a464da90b1e0c35236971ed5bb3b343366cb` | yes | https://tfhub.dev/mediapipe/tfjs-model/facemesh/1/default/1/group1-shard1of1.bin |
| `cdn/tfhub/facemesh/model.json` | 93,029 | `c922985d95e101e7fe56576a9a00366c72d3fab3604ce371cc9d85394abda99c` | yes | https://tfhub.dev/mediapipe/tfjs-model/facemesh/1/default/1/model.json |
| `cdn/tfhub/handdetector/group1-shard1of2.bin` | 4,194,304 | `007a65e43836907709b136066443f279d336f13a530965a2005eb7eb79f30f4a` | yes | https://tfhub.dev/mediapipe/tfjs-model/handdetector/1/default/1/group1-shard1of2.bin |
| `cdn/tfhub/handdetector/group1-shard2of2.bin` | 2,836,760 | `0fc96525c4e7a3596d088ac3a6e9324f8f38691b27515f118411de593802cc7d` | yes | https://tfhub.dev/mediapipe/tfjs-model/handdetector/1/default/1/group1-shard2of2.bin |
| `cdn/tfhub/handdetector/model.json` | 276,339 | `f1a675f1832f3054e4698e34b8c42e4794b1154f351f17789e03bd72350e9407` | yes | https://tfhub.dev/mediapipe/tfjs-model/handdetector/1/default/1/model.json |
| `cdn/tfhub/handskeleton/anchors.json` | 244,739 | `2313768e67c799cbd715ebc18ceef32e87786f1e6ee5df9dab352bb82147ee83` | yes | https://tfhub.dev/mediapipe/tfjs-model/handskeleton/1/default/1/anchors.json |
| `cdn/tfhub/handskeleton/group1-shard1of2.bin` | 4,194,304 | `f7d29046066feecd4691c5b23f0ecaad46880ab17db861bada6aad7a9abc22dc` | yes | https://tfhub.dev/mediapipe/tfjs-model/handskeleton/1/default/1/group1-shard1of2.bin |
| `cdn/tfhub/handskeleton/group1-shard2of2.bin` | 1,307,976 | `f5bde06bf1c292edf605f4c29549aadb1f0c750f0cc1d0a360ba584b07adb84d` | yes | https://tfhub.dev/mediapipe/tfjs-model/handskeleton/1/default/1/group1-shard2of2.bin |
| `cdn/tfhub/handskeleton/model.json` | 276,576 | `759a0bc18afbbcc6deeecb3025b917ba07c6793ef223842abd87b0977d8a3e4b` | yes | https://tfhub.dev/mediapipe/tfjs-model/handskeleton/1/default/1/model.json |
| `cdn/tfjs/1.3.1/tf.min.js` | 900,223 | `cacc44b288b5e3362fe388e8058cdb9027e54018725c373d4c8d4831c1cbbd0f` | yes | https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@1.3.1/dist/tf.min.js |
| `cdn/tm-pose/0.8/teachablemachine-pose.min.js` | 718,707 | `eb956a201ae97447bc3febe20f05e84e8edad98a5d1a41c01533bcae989c1849` | yes | https://cdn.jsdelivr.net/npm/@teachablemachine/pose@0.8/dist/teachablemachine-pose.min.js |
| `cdn/tm-samples/0rX_3hoH/metadata.json` | 240 | `837d29fe18aa21cc03fcc8b7a91e130c5b43a1d32e2c3d4962b153f5043555ab` | yes | https://teachablemachine.withgoogle.com/models/0rX_3hoH/metadata.json |
| `cdn/tm-samples/0rX_3hoH/model.json` | 91,916 | `8f16d9e369248e4c3a562d17457f991cac63d99da11bf2ee1616f0ecbb586956` | yes | https://teachablemachine.withgoogle.com/models/0rX_3hoH/model.json |
| `cdn/tm-samples/0rX_3hoH/model.weights.bin` | 2,154,432 | `88876abe10cb917bdbc7d537f200f83e2f97a8f0947cc6329186449be9eda51c` | yes | https://teachablemachine.withgoogle.com/models/0rX_3hoH/model.weights.bin |
| `cdn/tm-samples/aqQcgCOtq/metadata.json` | 353 | `5fb068b60ddc1b70aa7176272b5789ec9bf42d5a4b7096829de1647de12d8d1d` | yes | https://teachablemachine.withgoogle.com/models/aqQcgCOtq/metadata.json |
| `cdn/tm-samples/aqQcgCOtq/model.json` | 1,535 | `4c838ed1a4b56af3976e1dc13ed26264e86633ba1d3860a396a207e3f998a3c4` | yes | https://teachablemachine.withgoogle.com/models/aqQcgCOtq/model.json |
| `cdn/tm-samples/aqQcgCOtq/model.weights.bin` | 5,897,200 | `dc8105afd9430cf32d7073bf6e3fb4591eed8e4dbeeeb488046200c7c28018b6` | yes | https://teachablemachine.withgoogle.com/models/aqQcgCOtq/model.weights.bin |
| `cdn/tm-samples/xP0spGSB/metadata.json` | 148 | `29900accf7434050c415cc9e8a0d1f610642e9c6eba3abb7cacd182df4339257` | yes | https://teachablemachine.withgoogle.com/models/xP0spGSB/metadata.json |
| `cdn/tm-samples/xP0spGSB/model.json` | 6,067 | `c04cf212bb1dfe58c01fe096b789017130e00755d75fbbbdda9eca066b0fe27d` | yes | https://teachablemachine.withgoogle.com/models/xP0spGSB/model.json |
| `cdn/tm-samples/xP0spGSB/model.weights.bin` | 5,738,668 | `9d8850ffabf555eecc2f7d5598a40f905d31a98e2ad1c49e0005c9f538e5d619` | yes | https://teachablemachine.withgoogle.com/models/xP0spGSB/model.weights.bin |

Notes / 備註：

- `cdn/alt-models/ml2-efficientnet_b0/`、`ml2-resnet50v2/` 是從 Keras Applications 的 ImageNet 權重轉出來的，
  只用於未發布的實驗版；權重的授權未確認。
- `cdn/alt-models/tasks-vision/` 是 MediaPipe tasks-vision 的 `vision_bundle.mjs`、wasm 與 Google 提供的 `.task` 模型；
  `vision_bundle.mjs` 與 wasm 四個檔是 npm 套件 `@mediapipe/tasks-vision` 0.10.21，兩個 `.task` 是 Google 模型下載站的 float16 第 1 版；
  2026-11-23 下載後逐檔比對，SHA-256 與上表相同。上游：https://github.com/google-ai-edge/mediapipe
- `cdn/alt-models/hands/`、`mobilenet-v2-100/`、`lib/` 只用於舊實驗線（腳本不在本倉庫），來源網址未確認。
- `cdn/tfhub/` 與 `cdn/kaggle/models/mediapipe|google/` 有部分是同一個模型放在兩個路徑（SHA-256 相同）。

### 6.2 `app/static/`

| Folder 資料夾 | Files 檔數 | Bytes | File types 檔案類型 |
|---|---|---|---|
| `static/assets` | 2900 | 120,915,711 | .gif 157, .jpg 24, .png 1507, .svg 857, .wav 355 |
| `static/blocks-media` | 142 | 381,780 | .cur 6, .gif 2, .mp3 4, .ogg 4, .png 2, .svg 120, .wav 4 |
| `static/extensions` | 1 | 9,993 | .js 1 |
| `static/favicon.ico` | 1 | 34,494 | .ico 1 |
| `static/microbit` | 1 | 1,158,668 | .hex 1 |
| Total 合計 | 3045 | 122,500,646 | |

SHA-256 of the sorted listing `<sha256>  <path>` (one line per file, LF line endings, sorted by path) of all 3045 files / 全部檔案的「`<sha256>  <路徑>`」清單（每檔一行、LF、依路徑排序）的 SHA-256：

`cbb9cbae28ffc4775e9bbf6b66e166e16b14e324732c4219de04b9624258d1a0`

Files outside `static/assets/` / `static/assets/` 以外的檔：

| Path 路徑 | Bytes | SHA-256 |
|---|---|---|
| `static/extensions/example-extension.js` | 9,993 | `0e437e3f6ec8cfe68984753ee3ab63884ad3f6ba51ee69eb3fbb9b200deeb6fc` |
| `static/favicon.ico` | 34,494 | `caad22f8bba29de219159e5ad89792f4ac32d43b3cdbe58a97710342db758e3c` |
| `static/microbit/scratch-microbit-1.2.0.hex` | 1,158,668 | `6a0cc7c2927ef53c8a8e8e26b8df06778f0a9896af49a98b285f51fff58c53e2` |

`static/blocks-media/` 的 142 個檔沒有逐一列出。

**EN.** `static/assets/` holds the Scratch sample library (sprites, costumes, backdrops, sounds), one file per
asset named `<md5>.<ext>`. Online, the editor fetches the same files from
`https://assets.scratch.mit.edu/internalapi/asset/<md5>.<ext>/get/`. They are licensed CC BY-SA 2.0
(see `THIRD-PARTY-NOTICES.md`). `static/blocks-media/` comes from the scratch-blocks package and
`static/favicon.ico`, `static/extensions/`, `static/microbit/` from the scratch-gui build output.

**中文。** `static/assets/` 是 Scratch 範例素材庫（角色、造型、背景、音效），每個素材一個檔，檔名是 `<md5>.<副檔名>`；
連線時編輯器從 `https://assets.scratch.mit.edu/internalapi/asset/<md5>.<副檔名>/get/` 取同樣的檔。授權是 CC BY-SA 2.0
（見 `THIRD-PARTY-NOTICES.md`）。`static/blocks-media/` 來自 scratch-blocks 套件，`static/favicon.ico`、`static/extensions/`、
`static/microbit/` 來自 scratch-gui 的建置輸出。

### 6.3 In this repository / 已在倉庫裡的模型

`app/models/mobilenet_v1_0.25_224/`（ML2Scratch 的特徵模型，線上網址 `https://storage.googleapis.com/tfjs-models/tfjs/mobilenet_v1_0.25_224/`）與
`app/user-models/sample-image|sample-pose|sample-sound/`（Teachable Machine 範例模型，授權未確認）。

## 7. Build steps / 建置步驟

Requirements / 需求：Windows 10 或 11（64 位元）、Node.js 22（開發時用 22.20）、`npm install`（裝 Electron 33.2.1、electron-builder 25.1.8 與 @electron/fuses 1.8.0），
以及第 6 節的 `app/cdn/`、`app/static/`。

1. Generate the bundle / 產生 bundle：`node patch-178.js app\lib.min.js`
2. Edit `package.json` / 改 `package.json`：
   - `version`：例如 `1.7.7`
   - 加 `"displayVersion": "1.7.7"`（教學版 `"1.7.7-teaching"`）
   - 教學版另加 `"teachingEdition": true`
   - `build.win.artifactName` 與 `build.portable.artifactName` 兩處：比賽版 `Scratch3-AI-Edu-${version}-portable-competition.exe`，
     教學版 `Scratch3-AI-Edu-${version}-portable-teaching.exe`
   - `build.files` 另加 `"!app/cdn/alt-models/ml2-efficientnet_b0/**"`、`"!app/cdn/alt-models/ml2-resnet50v2/**"`
3. Package / 打包：`npm run dist`（輸出在 `dist/`）
4. Restore the working tree / 還原工作樹：`copy /Y backups\lib.min.js.bak-147-micfix app\lib.min.js`，`package.json` 改回原狀
   （`git diff package.json` 要是空的）。

Files added to the main process must be listed in `package.json` `build.files`; files outside `app/` are not packaged automatically.
主程序新增的 .js 檔要加進 `package.json` 的 `build.files`，`app/` 以外的檔不會自動進 asar。

## 8. Limitations / 限制

**EN.**

- The base bundles in `backups/` are build products. It has not been confirmed that the source tree
  described in sections 2 and 3 rebuilds any of them byte-for-byte. A build of that tree made on
  the development machine is 22,950,361 bytes, which matches none of the three base bundles.
- The versions between the base bundles (1.4.2 to 1.4.7) were made before the patch scripts existed;
  the steps are only partly recoverable from `patch-142d.js`.
- `app/cdn/` and `app/static/` are not in the repository. For several files the original download
  location and exact upstream version are unconfirmed (section 6).
- Licenses of some model weights, of the Teachable Machine sample models, of the micro:bit firmware
  and of individual fonts are unconfirmed (`THIRD-PARTY-NOTICES.md`).
- The signing key for the optional overlay-update mechanism is not part of the source. Anyone can
  build and run a modified version; a modified build must embed its own public key in
  `app/update-overlay.js` to accept its own updates.

**中文。**

- `backups/` 的基底 bundle 是編譯產物。第 2、3 節描述的原始碼樹能否位元一致地重建出其中任何一份，尚未確認。
  開發機上用那棵樹編出來的檔是 22,950,361 bytes，與三份基底 bundle 都不相同。
- 基底 bundle 之間的版本（1.4.2 到 1.4.7）是在有 patch 腳本之前做的，過程只能從 `patch-142d.js` 還原一部分。
- `app/cdn/` 與 `app/static/` 不在倉庫裡；其中若干檔的原始下載位置與確切的上游版本未確認（第 6 節）。
- 部分模型權重、Teachable Machine 範例模型、micro:bit 韌體、個別字型的授權未確認（`THIRD-PARTY-NOTICES.md`）。
- 覆蓋式更新（選用功能）的簽章私鑰不屬於原始碼。任何人都能建置並執行修改版；修改版要接受自己的更新，
  需把自己的公鑰寫進 `app/update-overlay.js`。

## 9. Which executables correspond to this tree / 哪些執行檔對應本樹

**EN.** From 1.7.0 on, the executables are built from this tree. Executables of 1.6.9 and earlier were built
from earlier revisions of the main process and are not reproduced by this tree.

**中文。** 1.7.0 起執行檔由本樹建置。1.6.9 與更早的執行檔是用較早版本的主程序建置的，本樹不對應那些版本。
