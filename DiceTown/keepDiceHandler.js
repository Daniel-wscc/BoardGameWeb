const { broadcast } = require('../utils/broadcast');

var DICE_FACES = ['9', '10', 'J', 'Q', 'K', 'A'];

function rollDice(count) {
    var result = [];
    for (var i = 0; i < count; i++) {
        result.push(DICE_FACES[Math.floor(Math.random() * 6)]);
    }
    return result;
}

function finishAllHands(wss, gameData) {
    var hands = {};
    gameData.userList.forEach(function(name) {
        hands[name] = gameData.players[name].keptDice;
    });

    broadcast(wss, {
        type: "dice_allHandsComplete",
        hands: hands,
        round: gameData.round,
        id: '系統訊息',
        date: Date.now(),
    }, 'dice');

    // 重置為等待狀態（之後接結算邏輯）
    gameData.gameState = 0;
    gameData.rollNumber = 0;

    // 重置玩家骰子
    gameData.userList.forEach(function(name) {
        gameData.players[name].keptDice = [];
        gameData.players[name].currentDice = [];
    });

    console.log("[DiceTown] All hands complete for round " + gameData.round);
}

function startNextRoll(wss, gameData) {
    gameData.rollNumber++;
    gameData.playersReady = [];

    broadcast(wss, {
        type: "dice_rollStart",
        rollNumber: gameData.rollNumber,
        id: '系統訊息',
        date: Date.now(),
    }, 'dice');

    // 個別發送骰子結果
    wss.clients.forEach(function(client) {
        if (client.gameType === 'dice' && gameData.userList.includes(client.id)) {
            var p = gameData.players[client.id];
            var remaining = 5 - p.keptDice.length;

            if (remaining <= 0) {
                // 已滿 5 顆
                p.currentDice = [];
                gameData.playersReady.push(client.id);
                client.send(JSON.stringify({
                    type: "dice_rollResult",
                    dice: [],
                    keptDice: p.keptDice,
                    rollNumber: gameData.rollNumber,
                }));
            } else if (remaining === 1) {
                // 最後 1 顆：擲完自動保留
                var lastDie = rollDice(1);
                p.keptDice.push(lastDie[0]);
                p.currentDice = [];
                gameData.playersReady.push(client.id);
                client.send(JSON.stringify({
                    type: "dice_autoKept",
                    die: lastDie[0],
                    keptDice: p.keptDice,
                    rollNumber: gameData.rollNumber,
                }));
                broadcast(wss, {
                    type: "dice_playerKept",
                    playerId: client.id,
                    keptCount: 1,
                    totalKept: p.keptDice.length,
                    paid: 0,
                    money: p.money,
                    id: '系統訊息',
                    date: Date.now(),
                }, 'dice');
            } else {
                var dice = rollDice(remaining);
                p.currentDice = dice;
                client.send(JSON.stringify({
                    type: "dice_rollResult",
                    dice: dice,
                    keptDice: p.keptDice,
                    rollNumber: gameData.rollNumber,
                }));
            }
        }
    });

    console.log("[DiceTown] Roll " + gameData.rollNumber + " started");

    // 自動保留可能讓所有人都完成，遞迴檢查
    checkAllPlayersReady(wss, gameData);
}

function checkAllPlayersReady(wss, gameData) {
    if (gameData.playersReady.length < gameData.userList.length) return;

    // 所有人都選完了
    var allComplete = gameData.userList.every(function(name) {
        return gameData.players[name].keptDice.length >= 5;
    });

    if (allComplete) {
        finishAllHands(wss, gameData);
    } else {
        startNextRoll(wss, gameData);
    }
}

function handleKeepDice(wss, ws, gameData, msg) {
    if (gameData.gameState !== 1) return;

    var player = gameData.players[ws.id];
    if (!player) return;

    // 防止重複提交
    if (gameData.playersReady.includes(ws.id)) return;

    var keptIndices = msg.kept || [];
    var currentDice = player.currentDice;

    // 驗證索引合法性
    for (var i = 0; i < keptIndices.length; i++) {
        if (keptIndices[i] < 0 || keptIndices[i] >= currentDice.length) return;
    }

    // 只剩 1 顆骰子時，強制保留
    if (currentDice.length === 1 && keptIndices.length === 0) {
        keptIndices = [0];
    }

    // 至少要保留 1 顆
    if (keptIndices.length === 0) {
        ws.send(JSON.stringify({ type: "dice_error", text: "至少要保留 1 顆骰子" }));
        return;
    }

    // 計算費用：免費保留 1 顆，多留的每顆 $1
    var cost = keptIndices.length > 1 ? keptIndices.length - 1 : 0;

    if (player.money < cost) {
        ws.send(JSON.stringify({ type: "dice_error", text: "金錢不足" }));
        return;
    }

    // 扣費
    player.money -= cost;
    gameData.stagecoach += cost;

    // 保留選中的骰子
    for (var j = 0; j < keptIndices.length; j++) {
        player.keptDice.push(currentDice[keptIndices[j]]);
    }
    player.currentDice = [];

    gameData.playersReady.push(ws.id);

    // 廣播保留資訊
    broadcast(wss, {
        type: "dice_playerKept",
        playerId: ws.id,
        keptCount: keptIndices.length,
        totalKept: player.keptDice.length,
        paid: cost,
        money: player.money,
        id: '系統訊息',
        date: Date.now(),
    }, 'dice');

    console.log("[DiceTown] " + ws.id + " kept " + keptIndices.length + " dice, paid $" + cost);

    // 檢查是否所有人都選完
    checkAllPlayersReady(wss, gameData);
}

module.exports = handleKeepDice;
