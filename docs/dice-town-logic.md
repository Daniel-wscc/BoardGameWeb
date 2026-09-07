# 骰子鎮 (Dice Town) - 遊戲邏輯設計

## 基本資訊
- 玩家人數：2~5 人
- 每人裝備：1 個骰盅、5 顆撲克骰（面：9, 10, J, Q, K, A）、8 元起始金
- 遊戲時間：約 30~45 分鐘

---

## 遊戲流程

```
[遊戲開始] → [設置場景] → [回合循環] → [結束條件觸發] → [計分] → [宣布贏家]
                               ↓
                     ┌─────────────────────┐
                     │  Phase 1: 擲骰組牌  │
                     │  Phase 2: 結算地點  │
                     │  Phase 3: 檢查結束  │
                     └─────────────────────┘
```

---

## Phase 0: 遊戲設置 (Setup)

```javascript
gameData = {
    players: [],           // { id, name, money: 8, nuggets: 0, properties: [], storeCards: [], dice: [], keptDice: [] }
    goldMine: 30,          // 金礦剩餘數量
    bank: 3,               // 銀行金額
    stagecoach: 0,         // 驛馬車累積金額（玩家付的保留費）
    propertyDeck: [],      // 地產牌庫
    propertyDisplay: [],   // 翻開的 3 張地產牌
    storeDeck: [],         // 雜貨店牌庫
    sheriffId: null,       // 目前警長的玩家 ID（初始為最年輕的玩家）
    round: 0,
    phase: 'setup',        // setup | rolling | resolving | ended
    subPhase: '',          // 細部階段
}
```

---

## Phase 1: 擲骰組牌 (Rolling & Building Hand)

### 流程（共 5 輪，所有玩家同時進行）

```
輪次 1: 擲 5 顆 → 保留至少 1 顆（免費）→ 剩 4 顆
輪次 2: 擲 4 顆 → 保留至少 1 顆（免費）→ 剩 3 顆
輪次 3: 擲 3 顆 → 保留至少 1 顆（免費）→ 剩 2 顆
輪次 4: 擲 2 顆 → 保留至少 1 顆（免費）→ 剩 1 顆
輪次 5: 擲 1 顆 → 自動保留
```

### 保留規則
- 每輪可免費保留 **1 顆**骰子
- 想多保留：每多 1 顆額外付 **$1**（放入驛馬車）
- 想 0 顆都不保留：也要付 **$1**
- 已提前湊滿 5 顆的玩家：等待其他人，最後可免費重骰剩餘骰子一次（但必須接受結果）

### WebSocket 訊息流

```
Server → All:    { type: "diceRollStart", rollNumber: 1 }
Server → Each:   { type: "diceResult", dice: ["9","10","J","Q","K"] }  // 個別發送
Client → Server: { type: "keepDice", kept: [0, 2], payment: 1 }       // 保留索引 0, 2（多留1顆付$1）
Server → All:    { type: "diceKeptCount", playerId: "xxx", keptCount: 2 }  // 廣播保留數量（不透露花色）
// 重複直到所有人湊滿 5 顆
Server → All:    { type: "diceRollComplete" }  // 所有人組牌完成
```

---

## Phase 2: 結算地點 (Location Resolution)

按照固定順序結算 7 個地點，每個地點比較對應花色的數量：

### 結算順序 & 規則

| # | 地點 | 比較 | 贏家獎勵 |
|---|------|------|----------|
| 1 | 金礦 (Gold Mine) | 最多 **9** | 每顆 9 = 1 金塊（從金礦堆取） |
| 2 | 銀行 (Bank) | 最多 **10** | 拿走銀行所有錢 |
| 3 | 雜貨店 (General Store) | 最多 **J** | 抽 J 數量的牌，保留 1 張（牌有特殊效果或分數） |
| 4 | 沙龍 (Saloon) | 最多 **Q** | 從其他玩家偷 Q 數量的牌，保留 1 張 |
| 5 | 警長 (Sheriff) | 最多 **K** | 成為新警長（遊戲結束時值 5 分，且負責裁決平手） |
| 6 | 市政廳 (Town Hall) | **最佳牌型** | 贏得 1 張地產牌 + 每顆 A 額外拿 1 張（最多 3 張） |
| 7 | Doc Badluck | 本輪什麼都沒贏的玩家 | 選擇一項補償（見下方） |

### 銀行 & 驛馬車補充
- 銀行結算後，驛馬車的錢轉入銀行
- 如果沒人有 10，銀行錢累積到下一輪

### 牌型大小（市政廳用）

```
五條 > 鐵支 > 葫蘆 > 順子 > 三條 > 兩對 > 一對 > 散牌

花色大小（同牌型時比較）：A > K > Q > J > 10 > 9
```

### 平手處理
- 所有平手由**警長**裁決
- 玩家可以賄賂警長（金塊、錢、牌）

### Doc Badluck 補償選項
本輪沒在任何地點獲勝的玩家，可選擇一項：

| 骰面 | 效果 |
|------|------|
| 9 或 10 | 保護自己 2 張地產牌不被偷 |
| J | 從雜貨店抽 1 張牌 |
| Q | 從任一玩家偷 1 張牌 |
| K | 所有其他玩家各付你 $2 |
| A | 所有其他玩家各給你 1 金塊 |

---

## Phase 3: 檢查結束條件

```javascript
function checkGameEnd(gameData) {
    return gameData.goldMine <= 0 || gameData.propertyDeck.length + gameData.propertyDisplay.length <= 0;
}
```

任一條件滿足時，遊戲結束：
- 金礦堆被拿光
- 地產牌全部發完

---

## 計分

```javascript
function calculateScore(player, sheriffId) {
    let score = 0;
    score += player.nuggets;                                    // 1 金塊 = 1 分
    score += Math.floor(player.money / 2);                      // 2 元 = 1 分
    score += player.properties.reduce((sum, p) => sum + p.value, 0);  // 地產牌面值
    score += player.storeCards.reduce((sum, c) => sum + c.value, 0);  // 雜貨牌面值
    if (player.id === sheriffId) score += 5;                    // 警長 = 5 分
    return score;
}
```

---

## 需要的 WebSocket 訊息類型

### Client → Server
| type | 說明 |
|------|------|
| `keepDice` | 選擇保留哪些骰子 |
| `sheriffDecide` | 警長裁決平手 |
| `docBadluckChoice` | Doc Badluck 補償選擇 |
| `saloonSteal` | 沙龍偷牌目標 |
| `townHallPick` | 市政廳選擇地產牌 |
| `storeKeep` | 雜貨店保留哪張牌 |

### Server → Client
| type | 說明 |
|------|------|
| `diceRollStart` | 新一輪擲骰開始 |
| `diceResult` | 個別骰子結果（私密） |
| `diceKeptCount` | 廣播某玩家保留了幾顆（公開） |
| `diceRollComplete` | 所有人組牌完成 |
| `locationResult` | 某地點結算結果 |
| `sheriffRequest` | 請求警長裁決 |
| `docBadluckTurn` | 輪到某玩家選 Doc Badluck |
| `roundEnd` | 回合結束，更新所有人狀態 |
| `gameEnd` | 遊戲結束，公布分數 |

---

## 伺服器端狀態機

```
SETUP → ROLLING → RESOLVING_GOLD_MINE → RESOLVING_BANK → RESOLVING_STORE
  → RESOLVING_SALOON → RESOLVING_SHERIFF → RESOLVING_TOWN_HALL
  → RESOLVING_DOC_BADLUCK → ROUND_END → (回到 ROLLING 或 GAME_END)
```

每個 RESOLVING 階段可能需要等待玩家互動（警長裁決、沙龍選目標等），
完成後自動進入下一個地點的結算。
