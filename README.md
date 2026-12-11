# Life Planning Analysis · 人生規劃分析

[繁體中文](#繁體中文) · [English](#english)

## 總覽 · Overview

![每週時間總覽，顯示時數摘要、分類占比與每日時數圖表。 Weekly time overview with summary cards, category breakdown, and daily hours.](docs/images/overview.png)

*展示畫面使用虛構資料。 Screenshot uses fictional data.*

## 繁體中文

以 Flask 建置的時間紀錄工具，支援週報分析、歷史日誌搜尋與任務里程碑。介面可切換繁體中文與英文。

### 本機啟動

安裝 Python、Node.js 和 npm 後，在專案目錄執行下列指令。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm run build
npm start
```

建置指令會檢查 Python 和 JavaScript 並執行測試。前端無需安裝 npm 套件。[開啟本機總覽](http://127.0.0.1:5055)

### 主要功能

| 頁面 | 用途 |
| --- | --- |
| 總覽 | 查看每日時數與分類占比，下載範本、上傳 CSV 或匯出分類摘要。 |
| 時間紀錄 | 依日期、分類或關鍵字篩選本期紀錄，並開啟活動全文。 |
| 歷史日誌 | 用行事曆選日期，或依活動內容、日期與檔名搜尋。日期由近到遠，同一天依開始時間由早到晚。 |
| 任務里程碑 | 規劃每週里程碑、編輯重點與追蹤進度。可下載 CSV 備份，匯入時追加任務。 |

### 記錄與上傳

1. 選擇「下載範本」，指定起始週日，再下載週日到週三或週日到週六的 CSV。
2. 用 Excel 編輯時段及分類內容，保留欄名並另存為 **CSV UTF-8（逗號分隔）**。
3. 每個檔案上傳一週的資料，並選擇相符的分析期間。每份檔案上限為 5 MB、10,000 筆。

有填寫分類的時段計入記錄時數。同列有多個分類時，時數平均分配。實際占用時數會合併重疊時段。每日平均以所選期間的 4 天或 7 天計算。

### 資料與隱私

| 路徑 | 用途 |
| --- | --- |
| `db/` | 個人歷史 CSV。資料夾不存在時，歷史日誌會讀取 `examples/history/` 的虛構紀錄。 |
| `.data/shared.sqlite3` | 本機各期間最新上傳，以及已儲存的任務和里程碑。 |
| `examples/`、`tests/fixtures/` | 應用程式範例與測試使用的虛構 CSV。 |
| `.data/demo.sqlite3` | 公開展示使用的獨立資料庫。 |

Git 已排除 `db/`、`.data/` 和 `.preview/`。請另外備份個人 CSV 與 SQLite，並將個人匯出檔和截圖留在 Git 儲存庫外。

**能連到個人服務的人可以讀取歷史日誌與共用上傳、替換共用上傳，以及編輯任務。** 對外分享請使用下方的展示實例。

### 公開展示

在第一個終端機啟動展示實例。

```sh
.venv/bin/python scripts/demo.py
```

展示版使用虛構日誌與範例任務。訪客可在當次工作階段分析 CSV。共用上傳與任務編輯已停用。[開啟本機展示](http://127.0.0.1:5056)

安裝 Cloudflare 的 `cloudflared` 後，在第二個終端機開啟暫時的 HTTPS 通道。

```sh
cloudflared tunnel --url http://127.0.0.1:5056 --protocol http2
```

分享通道輸出的網址。展示期間請保持服務與通道運作，通道重啟後網址可能變更。

## English

A bilingual Flask app for analyzing weekly time logs, searching past activities, and tracking task milestones. The interface supports Traditional Chinese and English.

### Run locally

Install Python, Node.js, and npm. From the project directory, run:

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm run build
npm start
```

Open [the local dashboard](http://127.0.0.1:5055). The build checks Python and JavaScript and runs the test suite. The frontend has no npm dependencies.

### Use the app

| Page | What you can do |
| --- | --- |
| Overview | Compare category shares and daily hours. Download a blank template, upload a CSV, or export a category summary. |
| Time log | Filter the current period by date, category, or keyword. Open long notes in the activity reader. |
| Log history | Search activity text, dates, or filenames. Select a day in the calendar and open an entry to read its full note. Results show the newest dates first and sort each day by start time. |
| Task Milestones | Plan weekly milestones, track completion, and edit task and weekly summaries. View progress in the tracker, checklist, or board. Export tasks as CSV or import a backup to append tasks. |

### Record and upload time

1. Choose **Download template**, select a Sunday, and download the Sunday–Wednesday or Sunday–Saturday CSV.
2. Open it in Excel, edit or copy the time slots, and fill in the relevant category cells. Keep the column headers and save as **CSV UTF-8 (Comma delimited)**.
3. Upload one week per file and select the matching analysis period. Files can contain up to 5 MB and 10,000 entries.

Each filled row contributes its duration to logged hours. When a row has multiple categories, they share that duration equally. Occupied hours count overlapping time once. Blank template rows contribute no hours. Daily averages use all four or seven calendar days in the selected period.

### Data and privacy

| Path | Contents |
| --- | --- |
| `db/` | Your historical CSV logs. When this directory is absent, Log history shows the fictional archive in `examples/history/`. |
| `.data/shared.sqlite3` | The local server's latest upload for each period and its saved tasks and milestones. |
| `examples/` and `tests/fixtures/` | Fictional CSVs for the app's examples and automated tests. |
| `.data/demo.sqlite3` | The separate database for the public demo. |

Git ignores `db/`, `.data/`, and `.preview/`. Back up your historical CSVs and personal SQLite database separately. Keep personal exports and screenshots out of the repository.

**Anyone who can reach the personal server can read its history and shared uploads, replace shared uploads, and edit tasks.** Use the dedicated demo instance when sharing a public link.

### Share a public demo

Start the demo in one terminal:

```sh
.venv/bin/python scripts/demo.py
```

The demo runs at [127.0.0.1:5056](http://127.0.0.1:5056). It shows fictional history and a sample task. Visitors can analyze a CSV for their session. The demo disables shared uploads and task editing.

With Cloudflare's `cloudflared` installed, open a temporary HTTPS tunnel in a second terminal:

```sh
cloudflared tunnel --url http://127.0.0.1:5056 --protocol http2
```

Share the URL printed by the tunnel. The demo stays available while the server and tunnel are running. The temporary URL can change when the tunnel restarts.
