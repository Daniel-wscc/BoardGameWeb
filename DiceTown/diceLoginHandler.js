const { broadcast, escapeHtml } = require('../utils/broadcast');

function handleDiceLogin(wss, ws, gameData, msg) {
    var gameType = 'dice';
    ws.gameType = gameType;

    if (gameData.gameState !== 0) {
        ws.send(JSON.stringify({ type: "dice_alreadyStart" }));
        return;
    }

    if (gameData.userList.includes(msg.id)) {
        ws.send(JSON.stringify({ type: "dice_duplicateName", text: "此名稱已被使用" }));
        return;
    }

    if (gameData.userList.length >= 5) {
        ws.send(JSON.stringify({ type: "dice_roomFull", text: "房間已滿（最多5人）" }));
        return;
    }

    gameData.userList.push(msg.id);
    ws.id = msg.id;

    // 初始化玩家資料
    gameData.players[msg.id] = {
        money: 8,
        nuggets: 0,
        properties: [],
        storeCards: [],
        keptDice: [],
        currentDice: [],
    };

    broadcast(wss, {
        type: "dice_userList",
        user: gameData.userList,
        gameState: gameData.gameState,
    }, gameType);

    broadcast(wss, {
        type: "dice_welcome",
        text: escapeHtml(msg.id) + ' 加入了骰子鎮。',
        user: gameData.userList,
        id: '系統訊息',
        date: Date.now(),
    }, gameType);

    console.log("[DiceTown] Login:", msg.id);
}

module.exports = handleDiceLogin;
