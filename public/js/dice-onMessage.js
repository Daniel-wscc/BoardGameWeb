var diceMessageHandlers = {
    dice_userList: function(msg) {
        diceState.userList = msg.user;
        renderPlayerList();
    },
    dice_welcome: function(msg) {
        diceState.userList = msg.user;
        renderPlayerList();
        appendChat(msg.text, 'system');
    },
    dice_duplicateName: function(msg) {
        alert('此名稱已被使用，請重新命名');
        window.location.href = '/';
    },
    dice_roomFull: function(msg) {
        alert('房間已滿（最多5人）');
        window.location.href = '/';
    },
    dice_alreadyStart: function(msg) {
        alert('遊戲已經開始，請稍後加入');
        window.location.href = '/';
    },
    dice_error: function(msg) {
        appendChat(msg.text, 'system');
    },
    dice_gameStart: function(msg) {
        diceState.gameStarted = true;
        diceState.goldMine = msg.goldMine;
        diceState.bank = msg.bank;
        diceState.playersInfo = msg.players;

        $('#lobby').hide();
        $('#gameArea').show();
        updateInfoBar();
        renderPlayersStatus();
        appendChat('遊戲開始！第 ' + msg.round + ' 回合', 'system');
    },
    dice_rollStart: function(msg) {
        diceState.rollNumber = msg.rollNumber;
        diceState.waitingForKeep = false;
        // 重置選擇狀態
        diceState.selectedIndices = [];
        updateRollInfo();
        appendChat('第 ' + msg.rollNumber + ' 輪擲骰', 'system');
    },
    dice_rollResult: function(msg) {
        diceState.currentDice = msg.dice;
        diceState.keptDice = msg.keptDice || diceState.keptDice;
        diceState.selectedIndices = [];
        diceState.waitingForKeep = false;

        renderKeptDice();

        if (msg.dice.length === 0) {
            // 已滿 5 顆，自動跳過
            renderDice([]);
            $('.waiting-overlay').addClass('show');
            $('#btn_confirmKeep').hide();
        } else {
            $('.waiting-overlay').removeClass('show');
            renderDice(msg.dice);
            $('#btn_confirmKeep').show().prop('disabled', false);
            updateCostDisplay();
        }
        // 重置其他玩家的 ready 狀態
        $('.player-status').removeClass('ready');
    },
    dice_playerKept: function(msg) {
        appendChat(msg.playerId + ' 保留了 ' + msg.keptCount + ' 顆骰子' + (msg.paid > 0 ? '（付了 $' + msg.paid + '）' : ''), 'system');
        // 更新該玩家的金額
        if (diceState.playersInfo[msg.playerId]) {
            diceState.playersInfo[msg.playerId].money = msg.money;
        }
        // 標記為 ready
        $('#status_' + CSS.escape(msg.playerId)).addClass('ready').find('.status-text').text('已保留 ' + msg.totalKept + '/5');

        if (msg.playerId === myName) {
            diceState.waitingForKeep = true;
            diceState.myMoney = msg.money;
            updateInfoBar();
        }
    },
    dice_autoKept: function(msg) {
        diceState.keptDice = msg.keptDice;
        diceState.currentDice = [];
        diceState.waitingForKeep = true;
        renderKeptDice();
        renderDice([]);
        $('.waiting-overlay').addClass('show');
        $('#btn_confirmKeep').hide();
        appendChat('最後 1 顆骰子自動保留：' + msg.die, 'system');
    },
    dice_allHandsComplete: function(msg) {
        appendChat('所有人組牌完成！', 'system');
        renderAllHands(msg.hands);
        // 隱藏骰子操作區
        $('.dice-area').hide();
        $('.waiting-overlay').removeClass('show');
    },
    disconnect: function(msg) {
        diceState.userList = msg.user;
        renderPlayerList();
        appendChat(msg.text, 'system');
    },
};

ws.onmessage = function(evt) {
    var msg = JSON.parse(evt.data);
    console.log('[DiceTown] Received:', msg);
    if (diceMessageHandlers[msg.type]) {
        diceMessageHandlers[msg.type](msg);
    }
};
