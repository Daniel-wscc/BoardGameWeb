const { broadcast } = require('../utils/broadcast');

var DICE_FACES = ['9', '10', 'J', 'Q', 'K', 'A'];

function rollDice(count) {
    var result = [];
    for (var i = 0; i < count; i++) {
        result.push(DICE_FACES[Math.floor(Math.random() * 6)]);
    }
    return result;
}

function handleStartDiceGame(wss, ws, gameData, msg) {
    if (gameData.userList.length < 2) {
        ws.send(JSON.stringify({ type: "dice_error", text: "至少需要 2 位玩家" }));
        return;
    }
    if (gameData.gameState !== 0) {
        ws.send(JSON.stringify({ type: "dice_error", text: "遊戲已經開始" }));
        return;
    }

    gameData.gameState = 1;
    gameData.round = 1;
    gameData.rollNumber = 1;
    gameData.playersReady = [];

    // 重置所有玩家骰子狀態
    gameData.userList.forEach(function(name) {
        var player = gameData.players[name];
        player.keptDice = [];
        player.currentDice = [];
    });

    // 廣播遊戲開始
    var playersInfo = {};
    gameData.userList.forEach(function(name) {
        playersInfo[name] = { money: gameData.players[name].money };
    });

    broadcast(wss, {
        type: "dice_gameStart",
        players: playersInfo,
        goldMine: gameData.goldMine,
        bank: gameData.bank,
        round: gameData.round,
        id: '系統訊息',
        date: Date.now(),
    }, 'dice');

    // 第一輪擲骰：每人擲 5 顆
    broadcast(wss, {
        type: "dice_rollStart",
        rollNumber: 1,
        maxDice: 5,
        id: '系統訊息',
        date: Date.now(),
    }, 'dice');

    // 個別發送骰子結果
    wss.clients.forEach(function(client) {
        if (client.gameType === 'dice' && gameData.userList.includes(client.id)) {
            var dice = rollDice(5);
            gameData.players[client.id].currentDice = dice;
            client.send(JSON.stringify({
                type: "dice_rollResult",
                dice: dice,
                rollNumber: 1,
            }));
        }
    });

    console.log("[DiceTown] Game started, round 1, roll 1");
}

module.exports = handleStartDiceGame;
