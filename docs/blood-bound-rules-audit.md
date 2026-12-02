> 這是修正前的歷史稽核。2026-09-10 已依優先度修正，最新狀態請看 [修正紀錄](blood-bound-fixes.md)。本檔的 20／22 為當時結果；JSON 檔則由新版測試更新。

# 血契獵殺規則與流程稽核

日期：2026-09-10。結論：目前不能認定符合完整規則，有阻斷遊戲的缺陷。

## 規則依據與範圍

以 [Fantasy Flight Games 官方 Blood Bound 英文 V3 規則書](https://www.fantasyflightgames.com/ffg_content/Blood%20Bound/HB08_Blood_Bound_rules_eng_V3.pdf) 第 2、4–8 頁為基準；[官方產品頁](https://www.fantasyflightgames.com/en/products/blood-bound/)亦確認支援 6–12 人。中文角色譯名沿用專案。

本次為程式稽核與測試，沒有修改遊戲邏輯。沒有把網路文章中的自訂玩法當作正式規則，也沒有將本次 UI 修改回退。

## 可重跑的證據

- `node test/bloodBoundRules.audit.cjs`：42 項，20 通過、22 失敗。結束碼 1 是刻意呈現尚未修正的問題；失敗數不是独立 bug 數，也不是規則符合率。
- `npm test`：原有 2 項勝負測試通過，僅涵蓋紅、藍擊殺對方族長。
- `npm run simulate`：本次六人 WebSocket 模擬正常結束；輸出存於 `docs/blood-bound-existing-simulation.log`。它沒有規則斷言，不能視為通過驗收。
- 完整逐項結果：`docs/blood-bound-audit-results.json`。

新稽核直接呼叫正式伺服器 handlers，並在 Node VM 載入正式 `classLibrary.js`、`index.js`、`onMessage.js`、`skill.js`、`skill-Heal.js`。DOM、jQuery 動畫、音效、傳輸出口使用替身，不另寫一套遊戲引擎。測試確認訊息、變數、分支與例外，不涵蓋真瀏覽器動畫排程、實際多視窗操作或網路競態。隨機發牌只驗證單次各人數的結構，不代表統計公平性已驗證。

## 已確認問題

| 優先 | 問題與實際表現 | 程式位置 |
| --- | --- | --- |
| P0 | 身分洩漏：skill 訊息一律附上目標 `chara` 並廣播。弄臣以外的技能也會洩漏目標完整角色。其他玩家雖未在畫面上顯示，仍收到資料。 | `MessageType/SkillHandler.js:14,51` |
| P1 | 開局沒有鎖房：重設後只寫區域 `_gameState=1`，實際 `gameData.gameState` 仍為 0。測試能在開局後加入新玩家，welcome 又會重設既有玩家的前端状态。伺服器也允許不足六人開局。 | `MessageType/startGameHandler.js:24`、`MessageType/LoginHandler.js`、`public/js/onMessage.js:12` |
| P1 | 傳刀不同步：`knife` 路由只廣播，沒有更新伺服器持刀者；訊息內 `toKnife` 與 `haveKnife` 不一致。下一玩家能看到行動選項，但刀圖示和求助排除對象仍可能指向起始玩家。 | `messageHandler.js`、`MessageType/BroadcastHandler.js:6`、`public/js/onMessage.js:54,94` |
| P1 | 煉金術師流程缺欄位：前端送出的 `skill` 被伺服器丟棄，`needHelpID` 也未建立；前端收不到可執行的傷害／治療選擇。`Heal` 完全没有伺服器路由。 | `public/js/skill.js:249`、`MessageType/SkillHandler.js`、`messageHandler.js`、`public/js/onMessage.js:160` |
| P1 | 干涉資格狀態殘留：按下 Inter 就令 `beenHelp=true`，未被接受也不清除，之後直接受攻擊揭露 4 號仍能進入技能選單。 | `public/js/index.js:158`、`public/js/skill.js:64` |
| P1 | `banSkill` 接收錯誤：部分發送分支沒有 `skillEffects`；接收端直接存取 `.skill4`，重現 TypeError，該次訊息處理中斷。 | `public/js/skill.js:159`、`public/js/onMessage.js:285` |
| P1 | 調查官詛咒未完成：伺服器不保留 `curseList`，前端 `forEach` 拋錯；也沒有真／假詛咒的保存與結算。 | `MessageType/SkillHandler.js`、`public/js/onMessage.js:263`、`MessageType/GameOverHandler.js` |
| P1 | 調查官揭露與結算錯誤：`exposeBlue/Red/None` 按鈕函式未定義；三傷目標仍可被選；捕獲 B0/R0 結果被算成紅藍勝方。現有檢查把 N 與 B0/R0 混用。 | `public/index.html`、`public/js/index.js:190`、`public/js/onMessage.js:76`、`MessageType/GameOverHandler.js` |
| P1 | 盾牌防護可被合法 UI 點擊繞過：刺客、靈喻者的排除條件用 AND，能點到其他受保護者；狂戰士也會照樣發送針對受保護攻擊者的傷害。 | `public/js/index.js:235,255`、`public/js/skill.js:127` |
| P1 | 缺少伺服器回合權限驗證：非持刀玩家的 attack 也成功廣播。傷害、技能及 GameOver 多依賴客戶端訊息，沒有完整伺服器階段／傷口驗證。 | `MessageType/attackHandler.js`、`MessageType/TrueDamageHandler.js`、`MessageType/GameOverHandler.js` |
| P2 | 揭露等級會直接發動技能，沒有放棄介面；長老等角色不能保留不使用的選擇。 | `public/js/skill.js:25` |
| P2 | 長老以 reverse 切換族長：第二次發動會把族長切回小數字。以重複技能訊息重現；真正治療後重發流程目前另被 Heal 缺失阻擋。 | `MessageType/SkillHandler.js:21` |
| P2 | 結束後未關閉操作：GameOver 只翻牌與更新名單，沒有清除 action flags、對話框或建立結束階段。 | `public/js/onMessage.js:302` |
| 範圍差異 | UI 上限 10 人；雖然後端能生成 11、12 人角色，`player10` 被當作 index 1，且只建立 10 張玩家卡。11 人詛咒選擇數也沒有分支。 | `public/js/index.js:37,305`、`public/index.html`、`public/js/skill.js:143` |

## 通過項目的實際範圍

6–12 人發牌的唯一性／紅藍平衡／中立數量、基本第三／第四傷分支、已揭露等級不能提出干涉、受保護者仍可提出干涉、接受干涉後揭露等級、長老首次發動、刺客兩次揭露、技能傷害抑制技能、靈喻者強制等級、衛士三傷發出解除保護、法杖陣營替換、折扇跳過求助、基本族長／非族長勝負。

上述是分支通過，不能推論完整角色端到端流程通過。例如技能抑制的發送測試通過，但它的接收端測試失敗。

## 原模擬器為何不足以驗證

`test/gameSimulation.js` 自行維護 `exposedCount`、技能與持刀者，沒有執行正式前端。它會遮蔽本次發現的 `Heal`、`curseList`、`banSkill` 問題。

另外可直接讀到：`checkUnprotect` 等到 `isDead` 才解除；干涉候選未檢查等級是否已揭露，且排除了受保護者；技能結束時又把刀交回一般受傷者；`checkSkillChainDeath` 直接把死亡者對方判贏。本次日誌中藍隊為 B3、B4、B9，B9 因技能死亡卻輸出紅隊獲勝，正是最後一項問題的具體例子。

## 修正順序與待驗證事項

先修正身分訊息的可見範圍，以及伺服器的持刀、階段、傷口與動作驗證；再接通煉金術師、調查官及共用揭露訊息。然後重跑本稽核，擴充真詛咒勝方、雙衛士重疊防護、治療後重發技能和同時干涉的整合案例，最後做真瀏覽器多人連線回歸。

技能致命傷與回合移轉的細部先後、全部角色圖像上的陣營圖示是否與程式相符、重連與競態，尚未完整驗證。真詛咒勝利目前由缺少狀態／分支確認未實作，沒有杜撰一個系統尚不接受的資料結構來宣稱測試通過。規則上未定義的斷線處理屬產品設計，需另行決定。
