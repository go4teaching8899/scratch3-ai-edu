# Scratch3-AI-Edu

[English](README.md) | 繁體中文

Scratch3-AI-Edu 是 Scratch 3 編輯器的 Windows 離線 portable 版，內建三個使用攝影機的 AI 擴充
（ML2Scratch、Facemesh2Scratch、Handpose2Scratch）。只有一個 `.exe`，不用安裝、不用連網，
可以在學校電腦教室與電腦不連網的程式競賽中使用。

本倉庫放的是產生這些執行檔所需的原始碼：Electron 外殼、產生釋出版 bundle 的 patch 腳本、測試，
以及各授權要求的聲明文件。

目前的釋出版是 1.7.7。1.7.0 起執行檔由本樹建置。

## 非官方版本

這是 Scratch 3 與 Stretch3 的非官方修改版，與 Scratch Foundation、MIT、Stretch3 及各擴充的作者
都沒有隸屬、贊助或背書關係。見 [TRADEMARK.md](TRADEMARK.md)。

## 給誰用

- 想在網路不穩定的教室電腦上，用 Scratch 教影像、臉部、手部辨識的老師。
- 需要讓所有參賽者在相同硬體規則下使用同一套離線編輯器的競賽主辦單位。
- 想了解這個版本怎麼做出來、或想自己建置修改版的開發者。

## 功能

以下數字出自各版的版本說明（隨執行檔發布，不在本倉庫），是在一台 16 GB 筆電上用模擬鏡頭量到的，不代表其他硬體的表現。

### 三個 AI 模組

- **ML2Scratch**：在編輯器裡用攝影機訓練影像分類，學習資料可以存成 `.json` 檔再讀回。
- **Facemesh2Scratch**：把臉部特徵點座標做成積木。
- **Handpose2Scratch**：把手部特徵點座標做成積木。1.6.7 起手部辨識在背景執行，不拖慢舞台畫面。
- 三個模組同時開：舞台約每秒 62 格、手部辨識每秒約 11 次、臉部約 8.5 次（1.6.8 版本說明）。
  把電腦速度壓到四分之一，三個模組全開仍有每秒約 17 格。
- 作品裡重複放「開啟攝影機」積木，不會再越跑越卡。
- 長時間使用記憶體持平：三個模組連開 8 分鐘維持在 1.06 GB 上下；連續換 8 件作品從 1.33 GB 到 1.41 GB（1.6.8 版本說明）。
- 另外也編入了 TM2Scratch 與 TMPose2Scratch（Teachable Machine 模型），模型可以放在 `user-models` 資料夾，
  見 `app/user-models/README.txt`。

### 比賽版與教學版

兩個版次由同一份原始碼建置，只有 `package.json` 不同。

| | 比賽版 | 教學版 |
|---|---|---|
| 獨立顯卡 | 不使用（有內建顯示就用內建，否則改用 CPU） | 可使用 |
| 記憶體上限 | 16 GB | 無 |
| 視窗標題 | 無標示 | 前面有「【教學版】」 |
| 積木、辨識引擎、存檔格式 | 相同 | 相同 |

比賽版的獨立顯卡規則不能用命令列參數關掉。

### F2 效能檢測

按 F2 會跑一次效能檢測並顯示報告：可用性等級（A 到 D）、效能指數（0 到 100）、程式版本，
以及「競賽合規檢查」區塊。

### 自動儲存（1.6.9）

- 每 3 分鐘把有變更的作品和 ML2Scratch 學習資料另外存一份；作品正在執行時約 6 分鐘一次。沒有變更就不存。
- 檔案放在程式所在資料夾裡的 `Scratch3-AI-Edu-autosave\<電腦名稱>\`：作品 `autosave.sb3`、學習資料 `autosave-ml2.json`。
  每次開啟程式，上一次的檔會改名成 `autosave-prev-日期-時間.*`，保留 3 組：剛改名的這一組，加上最近的 2 組舊檔。
  1.7.0 起，電腦時鐘被調回去時剛改名的這一組也會留著；同一個時間已經有舊檔時不覆蓋，新的那一組檔名在時間後面多一個序號。
- 程式不會自己載入自動儲存檔。要找回作品，用「檔案 → 從你的電腦挑選」開作品，用「上傳學習資料」開學習資料。
- 程式出問題時在自動儲存資料夾的 `crash-log.txt` 寫一行紀錄，畫面上不跳視窗。

### 存檔

- 按「下載到你的電腦」會馬上出現等待視窗，存好之前不能重複按；檔案寫完後畫面顯示「已儲存：檔名」。
- 存檔還沒寫完就關程式，程式會等檔案寫完才關。
- 關閉程式前會先詢問，提醒存作品和學習資料；刪除角色前會先確認。
- 開啟副檔名大寫（`.SB3`）的作品，專案名稱不會不見（1.6.9）。

### 其他

- 作品檔（`.sb3`）在 1.5.2 以後各版、比賽版與教學版之間可以互通；ML2Scratch 學習資料（`.json`）在 1.6.x 各版與兩個版次之間可以互通。
  作品檔不包含學習資料，兩個都要存。
- 按 F1 開啟授權與致謝頁。
- 不需要網路。擴充原本要連網下載的函式庫與模型，都改由本機副本提供。

## 系統需求

- Windows 10 或 11，64 位元。
- AI 模組需要攝影機。
- 暫存資料夾所在的磁碟約 2 GB 可用空間（portable 執行檔啟動時會解壓到那裡）。
- 競賽機建議標準（F2 報告會檢查）：i5～i7 等級的 CPU、16 GB 記憶體、可用性等級 A（效能指數 85 分以上）。

## 從原始碼建置

請先讀 [SOURCE.md](SOURCE.md)。特別注意：`app/cdn/` 與 `app/static/`（執行時的函式庫、模型、Scratch 素材庫）不在本倉庫裡，
要先備齊才能執行或打包。

需求：Windows、Node.js 22、`npm install`。

1. 產生釋出版 bundle：
   ```
   node patch-178.js app\lib.min.js
   ```
   產出的 MD5 必須是 `48f79e3c4a108c034c90edbb827a9a53`。`patch-178.js` 會先執行 `patch-177.js`（1.7.7 第一次建置的 bundle，還沒有這項修正；MD5 `195c0ca351cd27f0ff876352d3d0b55a`），再修正 ML2Scratch 連續學習把顯示卡記憶體用完的問題：內含的 TensorFlow.js 1.7.4 會把釋放的 WebGL 材質全部留在池子裡、從不刪除，而每多學一筆就需要一塊新尺寸的材質，學到數千筆時繪圖環境遺失、視訊畫面變灰，之後儲存的學習資料全是 0。現在閒置材質超過上限就還給顯示卡、每筆學完釋放特徵張量；繪圖環境遺失時跳提示，並停止學習、下載與辨識。`patch-177.js` 會先執行 `patch-176.js`（1.7.6 的 bundle，MD5 `043d8d06bb0b0d22721e447ce0d5ecf5`），再加兩則提示與一項修正：要不到攝影機時提示可能正被其他程式或視窗使用（或找不到攝影機），下次開啟視訊會重新要求攝影機；載入的作品有用到 ML2Scratch 積木時提示目前沒有學習資料；同時出現多則提示時往下排、不重疊。搭配 `main.js` 的修改，視窗縮小或在背景時不再降速。`patch-176.js` 會先執行 `patch-175.js`（1.7.5 的 bundle，MD5 `bfc99b2fbcc929d6171676532b547dd6`），再加兩道保險，避免作品儲存後打不開：
   變數與清單裡的空值（null、undefined）存成空白文字；載入時作品檔裡變數與清單的 null 先補成空白文字再做格式檢查。`patch-175.js` 會先執行 `patch-174.js`（1.7.4 的 bundle，MD5 `627861c7cdb72caa1ae8672de2ae9bcb`），再修正一個錯誤：
   還沒有學習資料時，ML2Scratch「重置 [指定標籤]」不再出錯。`patch-174.js` 會先執行 `patch-173.js`（1.7.3 的 bundle，MD5 `bdd3b579c42a1fb525643b4e705ca7bf`），再改 ML2Scratch 取標籤的規則：
   最接近的 3 筆裡得票最多的標籤勝出，平手取最接近那一筆的標籤（1.7.3 以前是有得票的標籤裡排在最後的那一個）；
   還沒有辨識結果時「標籤」積木回報空字串。辨識結果可能與舊版不同。`patch-173.js` 會先執行 `patch-172.js`（1.7.2 的 bundle，MD5 `dac88f3394f6c4d223ff80958ef3c980`），再加：
   「標籤數量1～10」沒有範例時回報 0；關閉分類後改判斷間隔不會重新開始辨識；載入或新建專案時 ML2Scratch 的設定回預設值、
   學習資料清空；「標籤」監看框沒有結果時顯示空白；檔案選單改為「載入專案」「儲存專案」；頁面可接收主程序交來的作品檔。
   1.7.3 另外改了主程序（`main.js`、`open-project.js`）：用 .sb3 檔啟動會載入該作品（比賽版在已開啟的視窗載入；
   教學版可同時開多個視窗）；免安裝版每次啟動各自解壓（`portable.unpackDirName: true`），再啟動一次不會刪掉
   執行中那一份的檔案。
   `patch-172.js` 會先執行 `patch-171.js`（1.7.1 的 bundle，MD5 `49ff00c4dca0cca7ff095dd09438d3b6`：
   `patch-169.js` 的 1.6.9／1.7.0 bundle，MD5 `650aa14e84ec99adfc9cb289ced92564`，加上 ML2Scratch 把數字型別標籤與同樣內容的文字
   當成同一個標籤的修正），再加 ML2Scratch 的兩項修正：還沒有範例時「標籤數量[ ]」不再丟例外；
   判斷用的計時器同一時間只有一個，關閉分類後確實停止。
   1.7.2 另外改了主程序：兩個版本按 F12 都不再開啟開發者工具；免安裝版啟動時把解壓出來的檔案日期
   改成啟動當下（`unpacked-files.js`）。
   1.7.0 的改動在主程序（`main.js`、`autosave-store.js`、`crash-log.js`、`competition-guard.js`）、打包掛勾 `tools/flip-fuses.js`、授權頁與圖示。
2. 改 `package.json`：設 `version`，加 `displayVersion`，改兩處 `artifactName`；教學版另加 `"teachingEdition": true`。
   確切欄位列在 SOURCE.md 第 7 節。
3. 打包：
   ```
   npm run dist
   ```
   執行檔輸出在 `dist/`。
4. 還原工作樹：
   ```
   copy /Y backups\lib.min.js.bak-147-micfix app\lib.min.js
   ```
   並把 `package.json` 改回原狀（`git diff package.json` 要是空的）。

`app/lib.min.js` 是 22 MB 的 minified bundle，不要手改；修改一律寫進 patch 腳本。
patch 腳本的每個錨點都必須恰好符合一次，否則腳本中止。

不打包、直接從原始碼樹執行：`npm start`。獨立顯卡規則只在打包後的成品生效。

## 測試

單元測試（不需要執行檔，196 項）：

```
node --test test/*.test.js
```

`patch-*.test.js` 會實際跑 patch 腳本，所以需要 `backups/` 裡的三個檔。

對建置成品跑的端對端驗收腳本不在本倉庫。

## 目錄結構

| 路徑 | 內容 |
|---|---|
| `main.js`、`preload.js`、`update-check.js`、`autosave-store.js`、`crash-log.js`、`competition-guard.js`、`unpacked-files.js` | Electron 主程序：本機靜態伺服器、獨立顯卡規則、記憶體上限、F2 報告視窗、自動儲存、選用的更新檢查 |
| `app/` | 網頁程式：`lib.min.js`（bundle）、各 HTML 頁、效能檢測（`benchmark-*.js`）、`hand-worker.js`、`update-overlay.js`、內附模型、授權頁 |
| `patch-*.js` | 由基底 bundle 產生釋出版 bundle 的腳本 |
| `backups/` | 當作 patch 輸入的基底 bundle |
| `upstream-src/` | 本專案改過的上游原始檔與 diff |
| `test/` | 單元測試（`node --test`） |
| `tools/` | 打包掛勾 `flip-fuses.js`（設定 Electron fuse） |
| `licenses/`、`LICENSE`、`THIRD-PARTY-NOTICES.md`、`TRADEMARK.md`、`SOURCE.md` | 授權全文與聲明 |

## 授權與對應原始碼

本倉庫以 GNU Affero General Public License v3.0 only（AGPL-3.0-only）授權，見 [LICENSE](LICENSE)。
編進 bundle 的 AI 擴充是 AGPL-3.0，所以整個合併著作（包含發布的執行檔）都以 AGPL-3.0 散布。

執行檔的對應原始碼是本倉庫，加上 [SOURCE.md](SOURCE.md) 所列各上游倉庫的指定 commit。
SOURCE.md 也寫明了還沒確認的事項，包括基底 bundle 能否由原始碼樹位元一致地重建。

第三方元件保留各自的授權：[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 致謝

- Scratch（scratch-gui、scratch-vm 與相關套件）：Massachusetts Institute of Technology 與 Scratch Foundation，BSD-3-Clause；
  scratch-blocks，Apache-2.0。
- Stretch3 與 ML2Scratch、Facemesh2Scratch、Handpose2Scratch、TM2Scratch、TMPose2Scratch 各擴充：champierre，AGPL-3.0。
- ml5.js：ml5.js License v1.0（https://ml5js.org/license）。
- TensorFlow.js 與 tfjs-models：Google，Apache-2.0。
- MediaPipe：Google，Apache-2.0。
- Electron：MIT。

## Scratch 素材

範例角色、造型、背景與音效來自 Scratch，依創用 CC 姓名標示－相同方式分享 2.0（CC BY-SA 2.0，
https://creativecommons.org/licenses/by-sa/2.0/ ）授權。這些素材只為離線使用而重新封裝，內容未修改，仍以 CC BY-SA 2.0 釋出。

> Scratch is developed by the Lifelong Kindergarten Group at the MIT Media Lab. See http://scratch.mit.edu.

## 商標

「Scratch」名稱、Scratch 標誌與 Scratch Cat 是 Scratch Foundation 的商標。本專案未經商標權人授權或背書。
見 [TRADEMARK.md](TRADEMARK.md)。

## 用本程式做的作品與 scratch.mit.edu

依 Scratch 使用條款 4.4，用修改版 Scratch 編輯器做的作品不得上傳 scratch.mit.edu。
所以用本程式做的作品不適用該網站的上傳。這一條約束的是上傳的人，請提醒學生。

## 已知限制

- 實際上只支援 Windows。
- 版本說明裡的量測都是在一台 16 GB 筆電上用模擬鏡頭完成的。真實鏡頭、真人長時間操作、只有內建顯示的校園電腦、
  網路共用資料夾、還原系統都還沒有實測。
- 自動儲存是備份，不能取代存檔。最多會少掉最後 3 分鐘（作品一直在執行時約 6 分鐘）的內容。
  自動儲存檔不會自動清除，電腦換人使用時請清掉自動儲存資料夾。
- 畫面當掉後會停在當掉的樣子，按 F5 不會回來，要關掉程式重開。
- 舊實驗版 1.5.x 存的 ML2Scratch 學習資料（512 維）在 1.6.x（256 維）不能用，程式會跳出提示並取消載入。
- 暫存資料夾完全無法寫入時，portable 執行檔啟動時的解壓步驟仍可能失敗，比賽版的 16 GB 記憶體上限也可能設不上。
- 在同一個專案裡換用另一個攝影機擴充前，請先重新載入頁面（Ctrl+R），見 `app/user-models/README.txt`。
- 放在執行檔旁 `user-models` 資料夾的模型，在 Windows 上可能無法覆蓋內建的同名模型（讀程式碼得到的結論，未實測）。
- 兩個回報過的問題（程式突然關閉、畫面變白）成因未知；加自動儲存與當掉紀錄是為了減少損失並留下判斷依據。
- SOURCE.md 與 THIRD-PARTY-NOTICES.md 裡標「未確認」的事項。

## 無擔保

在適用法律允許的範圍內，本程式不提供任何擔保。見 [LICENSE](LICENSE) 第 15、16 條。
