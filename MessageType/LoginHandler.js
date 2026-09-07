const { broadcast, escapeHtml } = require('../utils/broadcast');

function handleLoginMessage(wss, ws, gameData, msg) {
    var gameType = msg.gameType || 'knife';
    ws.gameType = gameType;

    if (gameData.gameState == 0) {
        if (gameData.userList.includes(msg.id)) {
            ws.send(JSON.stringify({ type: "duplicateName", text: "此名稱已被使用，請重新命名" }));
            return;
        }
        gameData.userList.push(msg.id);
        ws.id = msg.id;

        // 發送該頻道的 firstUserList 給同頻道所有玩家
        var firstUserList = {
            type: "firstUserList",
            user: gameData.userList,
            gameState: gameData.gameState
        };
        broadcast(wss, firstUserList, gameType);

        var welcome = {
            type: "welcome",
            text: escapeHtml(msg.id) + ' 已連接。',
            user: gameData.userList,
            id: '系統訊息',
            date: Date.now()
        };
        broadcast(wss, welcome, gameType);
    }
    else {
        var alreadyStart = {
            type: "alreadyStart",
            gameState: gameData.gameState,
        };
        ws.send(JSON.stringify(alreadyStart));
    }
    console.log("Received [Login] message:", msg.text, "channel:", gameType);
}

module.exports = handleLoginMessage;
