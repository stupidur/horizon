# Ouiorganic 自訂試用包申請表

需求來源：[Basecamp](https://3.basecamp.com/3926929/buckets/32692354/card_tables/cards/10560822786)。

使用 Shopify section → Apps Script Web App `doPost(e)` → Google Sheets；不使用 Google Forms，不建立 Shopify customer，也不自動訂閱行銷。行銷同意只記錄 yes/no，預設隱藏。

## 目前狀態

- 主題表單、接收腳本、頁面模板已完成。
- [測試表格](https://docs.google.com/spreadsheets/d/1MOVRdTtjEbaQvkX696RRHW8cxw9izXjDTWjTKe4Phgw/edit)：`Submissions` 表頭已建立並凍結。
- [Apps Script 項目](https://script.google.com/u/2/home/projects/1iN95eVlhcBHxD_dTvhCNgjd5VFBq2K7tsDVvjpbwwi3f2O0R-2G9WotB/edit)：`Code.gs` 和 manifest 已存入；等待 Google 授權、初始化及部署。
- 尚未配置主題 endpoint，尚未完成真實店鋪跨域提交測試。未配置 endpoint 時按鈕停用。
- 測試表目前允許持連結者存取；收集真實資料前改為 Restricted，僅授權內部負責人及倉庫。

## 部署

1. 在 Apps Script 確認 `Code.gs` 與本目錄一致；manifest 使用 `Asia/Taipei` 和單一 spreadsheets scope。此 scope 的 Google 授權文字涵蓋帳號可存取的試算表；程式實際只使用 CONFIG 指定的表。
2. 執行 `setupSheet`，由擁有者完成 Google 授權。此函數核對表頭、設定文字格式及時間格式、凍結表頭並新增篩選，不覆寫已有申請。
3. Deploy → New deployment → Web app → Execute as Me → Who has access: Anyone。公開的是提交介面，表格本身應保持 Restricted。此步需擁有者同意新增權限及公開寫入端點。
4. 複製部署的 `https://script.google.com/macros/s/…/exec` URL。不要使用 `/dev` 或編輯器 URL。
5. Shopify 編輯器新增 **Cust Redemption Form**，填入 endpoint、campaign、sample、隱私權政策及文案。也可將頁面指派為 `page.redemption` 模板。
6. 修改 Apps Script 後，Manage deployments → Edit → New version → Deploy，主題通常不必換 URL。

## 欄位

| 欄位 | 說明 |
| --- | --- |
| submitted_at | 伺服器寫入時間 |
| request_id | 單次請求 UUID，用於網路異常後安全重試 |
| campaign | 活動識別，服務端限定 |
| name | 收件人姓名，必填 |
| phone | 電話，保留開頭 0／+，8–15 位數字 |
| email | 電子郵件，小寫化，格式校驗 |
| postal_code | 郵遞區號，文字格式，3–6 位數字 |
| city | 縣市，必填 |
| district | 鄉鎮市區，必填 |
| address | 詳細地址，必填 |
| sample | 試用包識別，服務端白名單 |
| privacy_consent | 必須為 yes 才接受申請 |
| marketing_consent | yes/no，選填且預設不勾選 |
| source_url | 來源頁面，不含 query/hash；此值由訪客提供，不可當成身份或來源驗證 |
| status | 初始 pending，倉庫可改為 processing/shipped/cancelled |
| tracking_number | 倉庫填寫物流單號 |
| notes | 內部備註 |

不要更名／重排 `Submissions` 前 17 欄；程式遇到表頭不符會拒絕寫入，避免欄位錯位。程式以文字儲存電話、郵遞區號並轉義試算表公式前綴。CSV 匯入倉庫系統時仍應設定相應欄為文字。

## 校驗與領取規則

- 前端 HTML validity + 服務端獨立驗證必填、長度、郵箱、電話、郵遞區號、同意條款、活動及試用包。
- 格式正確不能證明電話／郵箱存在，亦不能確認地址可投遞。若需驗證本人或訂單資格，需另接 OTP 或可信 Shopify 後端。
- `DEDUPLICATE_CONTACT` 預設 false：商家尚未確認一人限領規則。設 true 後，同活動中相同電話 **或** 郵箱不能重領；台灣 09… 與 +8869… 會正規化比較。換資料仍可繞過，不是身份認證。
- `ACCEPTING_SUBMISSIONS` 設 false 並重新部署，可暫停收件。
- 僅提交後儲存；沒有自動草稿，不保存未提交資料，也不將個資寫入瀏覽器 storage。
- 重試同一 payload 保留 request ID，避免「伺服器已存，瀏覽器沒收到」時產生第二筆；重新整理頁面會產生新 ID。若需跨重新整理去重，確認並啟用領取查重規則。
- Script lock 保護查重＋寫入；無法取得鎖時回傳 busy。
- 蜜罐僅為基礎防護，不是 CAPTCHA。公開端點可能被垃圾請求耗用配額；正式大流量活動需另外評估伺服器端機器人驗證、限流及配額監控。任何放在 theme 的 token 都不應當成秘密。

## 提交結果與跨域

前端以 `URLSearchParams` 發送簡單 POST，不附授權 header，不使用 `mode: no-cors`，只在讀到 `{ok:true, request_id:…}` 才顯示成功。Apps Script ContentService 會重新導向到 `script.googleusercontent.com`，需在真實店鋪網域驗證 CSP、跨域、重新導向與匿名權限。僅 server-side POST 成功不足以驗收。

若 fetch 失敗、逾時、回傳 HTML 登入頁或無法讀取 JSON，顯示「尚未確認」並保留輸入；資料可能已經存入，應使用同一畫面重試並核對 Sheet。

## 驗收

執行本機檢查：

```sh
node --check assets/cust-redemption-form.js
node tools/redemption-apps-script/test.cjs
shopify theme check --output json
```

測試資料只使用虛構姓名、example.com 郵箱及明確標記的假地址。核對：

1. 必填未完成／格式錯誤不能提交；繞過前端仍被服務端拒絕。
2. 真實店鋪頁面提交一筆，Sheet 新增一筆 pending，手機和郵遞區號前導 0 保留。
3. 同一 request ID 重送只保留一筆；啟用查重後確認同電話或郵箱的不同請求被拒絕。
4. 模擬失敗時不顯示成功、不清空表單；恢復後可重試。
5. 無 Google 登入也能提交，但不能讀取表格或申請資料。
6. 手機單欄／桌面雙欄、鍵盤焦點、checkbox、狀態提示正常。
7. 倉庫可用 Sheet 篩選 status，File → Download 匯出 CSV 或 XLSX。

## 官方參考

- [Web Apps 與 doPost 事件](https://developers.google.com/apps-script/guides/web)
- [ContentService 重新導向](https://developers.google.com/apps-script/guides/content)
- [LockService](https://developers.google.com/apps-script/reference/lock/)
- [Apps Script 配額](https://developers.google.com/apps-script/guides/services/quotas)
