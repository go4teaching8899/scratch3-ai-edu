# Third-party notices / 第三方元件聲明

Scratch3-AI-Edu is a combined work. The repository as a whole is distributed under the
GNU Affero General Public License v3.0 only (see `LICENSE`). The components below keep
their own licenses and copyright notices. Full license texts are in `licenses/`.

本專案是合併著作，整體以 AGPL-3.0-only 散布（見 `LICENSE`）。下列元件保留各自的授權與版權聲明，
授權全文放在 `licenses/`。標「未確認」的項目表示盤點時沒有查到可引用的第一手出處，沒有另外推測。
本文件不是法律意見。

Webpack 從 bundle 抽出的全部第三方授權註解在 `app/lib.min.js.LICENSE.txt`（730 行）。

## 1. Scratch（編譯進 `app/lib.min.js`）

| 元件 | 版本 | 授權 | 版權人 | 來源 |
|---|---|---|---|---|
| scratch-gui | 3.6.18（commit 13aa69e，2024-03-12） | BSD-3-Clause | Copyright (c) 2016, Massachusetts Institute of Technology | https://github.com/scratchfoundation/scratch-gui |
| scratch-vm | 3.0.0（npm） | BSD-3-Clause | Copyright (c) 2016, Massachusetts Institute of Technology | https://github.com/scratchfoundation/scratch-vm |
| scratch-render | 1.0.35 | BSD-3-Clause | 同上 | https://github.com/scratchfoundation/scratch-render |
| scratch-audio | 1.0.28 | BSD-3-Clause | 同上 | https://github.com/scratchfoundation/scratch-audio |
| scratch-storage | 2.3.28 | BSD-3-Clause | 同上 | https://github.com/scratchfoundation/scratch-storage |
| scratch-svg-renderer | 2.0.13 | BSD-3-Clause | 同上 | https://github.com/scratchfoundation/scratch-svg-renderer |
| scratch-paint | 2.2.2 | BSD-3-Clause | 同上 | https://github.com/scratchfoundation/scratch-paint |
| scratch-l10n | 3.18.3 | BSD-3-Clause | 同上 | https://github.com/scratchfoundation/scratch-l10n |
| scratch-parser | 5.1.1 | BSD-3-Clause | 同上 | https://github.com/scratchfoundation/scratch-parser |
| scratch-translate-extension-languages | 1.0.0 | BSD-3-Clause | 同上 | https://github.com/scratchfoundation/scratch-translate-extension-languages |
| scratch-sb1-converter | 1.0.26 | BSD-3-Clause | Copyright (c) 2018, Code-to-Learn Foundation d/b/a Scratch Foundation | https://github.com/scratchfoundation/scratch-sb1-converter |
| scratch-blocks | 1.1.6 | Apache-2.0 | Massachusetts Institute of Technology；源自 Google Blockly | https://github.com/scratchfoundation/scratch-blocks |
| cat-blocks（scratch-blocks 的別名套件） | 0.1.0-prerelease.20220318143026 | Apache-2.0 | 同上 | 同上 |
| @scratch/paper | 0.11.20221201200345 | MIT | Copyright (c) 2011 - 2020, Jürg Lehni & Jonathan Puckey | https://github.com/paperjs/paper.js （@scratch/paper 是 Scratch 維護的分支套件） |
| scratch-render-fonts（Scratch.ttf、NotoSans、SourceSerifPro、handlee、Knewave、Griffy、Grand9K-Pixel） | 1.0.2 | 套件附 Apache-2.0 與 SIL OFL 1.1 兩份授權文字；逐字型的授權未確認 | 各字型作者（逐一未確認） | https://github.com/scratchfoundation/scratch-render-fonts |

授權全文：`licenses/BSD-3-Clause-scratch.txt`、`licenses/BSD-3-Clause-scratch-sb1-converter.txt`、
`licenses/Apache-2.0.txt`、`licenses/MIT-paper.txt`、`licenses/OFL-1.1-scratch-render-fonts.txt`。

這個基底早於 Scratch 上游在 2024-11-25 把 scratch-gui／scratch-vm／scratch-render 改為 AGPL-3.0-only 的時間點，
所以這裡的 Scratch 本體仍是 BSD-3-Clause／Apache-2.0。

## 2. Stretch3 與 AI 擴充（編譯進 `app/lib.min.js`）

| 元件 | 版本（上游 commit） | 授權 | 版權人 | 來源 |
|---|---|---|---|---|
| ML2Scratch | 1747c6a（2025-05-02），另有本專案修改 | AGPL-3.0 | Junya Ishihara (champierre)；LICENSE 檔本身沒有版權行，姓名取自改授權前的 BSD 檔 | https://github.com/champierre/ml2scratch |
| Facemesh2Scratch | e958e20（2025-01-10），另有本專案修改 | AGPL-3.0 | 同上（檔內未明載） | https://github.com/champierre/facemesh2scratch |
| Handpose2Scratch | 8d70fa3（2025-10-01），另有本專案修改 | AGPL-3.0 | Junya Ishihara | https://github.com/champierre/handpose2scratch |
| TM2Scratch | d018790（2026-03-05） | AGPL-3.0 | champierre | https://github.com/champierre/tm2scratch |
| TMPose2Scratch | 2b14da3（2024-11-29），另有本專案修改 | AGPL-3.0 | champierre | https://github.com/champierre/tmpose2scratch |
| Stretch3（整合頁與腳本） | 版本未確認 | AGPL-3.0 | GitHub 帳號 stretch3（個人版權人未載明） | https://github.com/stretch3/stretch3.github.io |

這些擴充在 2024-11-28 由 BSD-3-Clause 改為 AGPL-3.0；本專案使用的都是改授權之後的 commit。
擴充的版權人是否只有一人未確認（另有其他貢獻者與翻譯者）。
本專案對擴充原始檔的修改在 `upstream-src/`，說明見 `SOURCE.md`。授權全文：`LICENSE`。

## 3. 機器學習函式庫與模型

| 元件 | 版本 | 授權 | 版權人 | 來源 |
|---|---|---|---|---|
| ml5.js（編譯進 bundle；另有 `app/cdn/stretch3/ml5-library/ml5.min.js`） | bundle：npm 0.12.2；`ml5.min.js` 的實際版本未確認 | ml5.js License v1.0（2021-05-20 以後的貢獻；之前的貢獻為 MIT）。套件的 package.json 寫 MIT，與 LICENSE.md 不一致，以 LICENSE.md 為準 | ml5.js 貢獻者 | https://github.com/ml5js/ml5-library ；授權：https://ml5js.org/license |
| TensorFlow.js | 1.7.4（bundle）；`app/cdn/tfjs/1.3.1/tf.min.js`；`app/cdn/alt-models/lib/tf.min.js`（檔頭 Copyright 2024，版本未確認） | Apache-2.0 | Google LLC | https://github.com/tensorflow/tfjs |
| @tensorflow-models：mobilenet 2.1.1、knn-classifier 1.2.6、facemesh 0.0.3、handpose 0.0.3、posenet 2.2.2、speech-commands 0.3.9 | 如左 | Apache-2.0 | Google LLC | https://github.com/tensorflow/tfjs-models |
| @teachablemachine/pose | 0.8.6（npm）；`app/cdn/tm-pose/0.8/` | Apache-2.0 | Google | https://github.com/googlecreativelab/teachablemachine-community |
| MediaPipe tasks-vision（`vision_bundle.mjs` 與 wasm） | 0.10.21（npm `@mediapipe/tasks-vision`） | Apache-2.0 | Google／The MediaPipe Authors | https://github.com/google-ai-edge/mediapipe |
| `hand_landmarker.task` | float16 | Apache-2.0（依 2021-10 的 model card；把握度中等） | Google | https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker |
| `face_landmarker.task`（不隨執行檔） | — | 未確認 | Google | 未確認 |
| MobileNet v1 0.25_224（`app/models/`，在本倉庫內） | — | 推定 Apache-2.0（tfjs-models 的 mobilenet 權重）；逐檔出處未確認 | Google | https://storage.googleapis.com/tfjs-models/tfjs/mobilenet_v1_0.25_224/ |
| blazeface、facemesh、handdetector、handskeleton、posenet 模型（`app/cdn/tfhub/`、`kaggle/`、`posenet/`） | — | 推定 Apache-2.0；未逐一確認 | Google／MediaPipe | 見 `SOURCE.md` 的清單 |
| Teachable Machine 範例模型（`app/user-models/sample-*`，在本倉庫內；`app/cdn/tm-samples/`） | 2020-03 | 未確認 | Google | https://teachablemachine.withgoogle.com/ |
| EfficientNet-B0、ResNet50V2 轉檔模型（只用於未發布的實驗版，不隨 1.6.x 正式版執行檔） | Keras Applications 的 ImageNet 權重 | 權重授權未確認 | 未確認 | 轉檔腳本不在本倉庫 |

授權全文：`licenses/Apache-2.0.txt`、`licenses/ml5-LICENSE.md`。
ml5.js 授權要求：把授權全文或 https://ml5js.org/license 的連結交給每一位取得者，使用時遵守 ml5.js Code of Conduct。
ml5.js 授權的 Code of Conduct 條款與 AGPL「不得附加額外限制」是否相容，未確認（上游 Stretch3 也是同樣的組合）。

## 4. Electron 外殼

| 元件 | 版本 | 授權 | 版權人 | 來源 |
|---|---|---|---|---|
| Electron | 33.2.1 | MIT | Copyright (c) Electron contributors；Copyright (c) 2013-2020 GitHub Inc. | https://github.com/electron/electron |
| Chromium 與其內含元件 | 隨 Electron | BSD 等多種 | The Chromium Authors 等 | 執行檔資料夾內的 `LICENSES.chromium.html` |
| electron-builder（只是建置工具，不進成品） | 25.1.8 | MIT | Loopline Systems／Vladimir Krivosheev | https://github.com/electron-userland/electron-builder |

授權全文：`licenses/MIT-electron.txt`。electron-builder 建置時會把 `LICENSE.electron.txt` 與 `LICENSES.chromium.html` 放進成品資料夾。

## 5. bundle 內其他函式庫

React 16.14.0（MIT，Facebook）、redux 3.7.2（MIT）、lodash 4.17.21（MIT）、jszip 3.10.1（MIT 或 GPL-3.0+，本專案選 MIT）、
DOMPurify 2.2.7／3.0.9（MPL-2.0 或 Apache-2.0，本專案選 Apache-2.0）、react-intl 2.9.0（BSD-3-Clause）、
twgl.js 4.4.0（MIT，Gregg Tavares）、papaparse 5.3.0（MIT）、minilog（MIT）、@vernier/godirect 1.5.0（BSD-3-Clause，Vernier）、
@microbit/microbit-universal-hex 0.2.2（MIT）、dapjs 2.3.0（MIT）、Microsoft tslib（0BSD／Apache-2.0）等。
各自的版權與授權註解原文見 `app/lib.min.js.LICENSE.txt`。

## 6. 素材、圖示、韌體

| 元件 | 授權 | 版權人／商標權人 | 來源 |
|---|---|---|---|
| Scratch 素材庫（角色、造型、背景、音效；`app/static/assets/`，不在本倉庫內） | CC BY-SA 2.0，不含有商標的素材 | Scratch Team／Scratch Foundation | Scratch 使用條款 5.2；https://scratch.mit.edu |
| 素材庫中的第三方商標素材 | 不因 CC 授權而可用於標示或宣傳產品 | 各第三方 | Scratch 使用條款 5.5 |
| Scratch 名稱、標誌、Scratch Cat、Gobo、Pico、Nano、Tera、Giga | 商標 | Scratch Foundation（基底版本的 TRADEMARK 檔寫 MIT） | 見 `TRADEMARK.md` |
| 執行檔與視窗圖示 `icon.ico`（1.7.0 起） | 本專案自己的圖樣；圖中字樣含「Scratch」，見 `TRADEMARK.md` | 本專案 | — |
| 頁面 favicon `app/static/favicon.ico`（不在本倉庫內，會被打包） | Scratch 貓臉圖樣，屬商標；不作為執行檔或視窗圖示 | Scratch Foundation（基底版本的 TRADEMARK 檔寫 MIT） | scratch-gui |
| `splash.bmp` | 本專案自製（文字與三個色點） | 本專案 | — |
| micro:bit 韌體（`app/30d09ba3….hex`、`app/static/microbit/scratch-microbit-1.2.0.hex`） | 未確認 | Scratch／micro:bit | 未確認 |

CC BY-SA 2.0 全文：https://creativecommons.org/licenses/by-sa/2.0/

Scratch 使用條款指定的標示句：

> Scratch is developed by the Lifelong Kindergarten Group at the MIT Media Lab. See http://scratch.mit.edu.

素材只為離線使用而重新封裝，內容未修改；在本專案中仍以 CC BY-SA 2.0 釋出。

## 7. 授權全文檔案

| 檔案 | 內容 |
|---|---|
| `LICENSE` | GNU Affero General Public License v3.0 |
| `licenses/BSD-3-Clause-scratch.txt` | BSD 3-Clause，Copyright (c) 2016, Massachusetts Institute of Technology |
| `licenses/BSD-3-Clause-scratch-sb1-converter.txt` | BSD 3-Clause，Copyright (c) 2018, Code-to-Learn Foundation d/b/a Scratch Foundation |
| `licenses/Apache-2.0.txt` | Apache License 2.0 |
| `licenses/MIT-electron.txt` | MIT，Electron |
| `licenses/MIT-paper.txt` | MIT，Paper.js |
| `licenses/ml5-LICENSE.md` | ml5.js License v1.0 |
| `licenses/OFL-1.1-scratch-render-fonts.txt` | SIL Open Font License 1.1（scratch-render-fonts 套件所附） |
| `app/lib.min.js.LICENSE.txt` | webpack 從 bundle 抽出的第三方授權註解 |
