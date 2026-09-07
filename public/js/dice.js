// 從 URL 參數取暱稱
var urlParams = new URLSearchParams(window.location.search);
var myName = urlParams.get('name');

if (!myName) {
    window.location.href = '/';
}

// WebSocket 連線
var protocol = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
var wsUrl = (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? protocol + window.location.hostname + ':3000'
    : protocol + window.location.hostname;
var ws = new WebSocket(wsUrl);

// 遊戲狀態
var diceState = {
    userList: [],
    gameStarted: false,
    rollNumber: 0,
    currentDice: [],
    keptDice: [],
    selectedIndices: [],
    waitingForKeep: false,
    myMoney: 8,
    goldMine: 30,
    bank: 3,
    playersInfo: {},
};

ws.onopen = function() {
    // 自動送出登入
    ws.send(JSON.stringify({
        type: "dice_login",
        id: myName,
        text: myName,
        gameType: "dice",
        date: Date.now(),
    }));
};

// --- UI 渲染 ---

function renderPlayerList() {
    var list = $('#playerList');
    list.empty();
    diceState.userList.forEach(function(name) {
        var suffix = (name === myName) ? ' (你)' : '';
        list.append('<li>' + escapeHtml(name) + suffix + '</li>');
    });
}

function renderPlayersStatus() {
    var container = $('.players-status');
    container.empty();
    diceState.userList.forEach(function(name) {
        var meClass = (name === myName) ? ' me' : '';
        container.append(
            '<div class="player-status' + meClass + '" id="status_' + CSS.escape(name) + '">' +
            '<div class="name">' + escapeHtml(name) + '</div>' +
            '<div class="status-text">等待中</div>' +
            '</div>'
        );
    });
}

function updateInfoBar() {
    $('#infoMoney').text('$' + diceState.myMoney);
    $('#infoGoldMine').text(diceState.goldMine);
    $('#infoBank').text('$' + diceState.bank);
    $('#infoRoll').text(diceState.rollNumber + ' / 5');
}

function updateRollInfo() {
    var remaining = 5 - diceState.keptDice.length;
    $('.roll-info').text('第 ' + diceState.rollNumber + ' 輪 — 擲 ' + remaining + ' 顆骰子');
    updateInfoBar();
}

function renderDice(dice) {
    var container = $('.dice-container');
    container.empty();
    dice.forEach(function(face, index) {
        var div = $('<div class="die" data-index="' + index + '">' + face + '</div>');
        div.on('click', function() { toggleDie(index); });
        container.append(div);
    });
    diceState.selectedIndices = [];
    updateCostDisplay();
}

function renderKeptDice() {
    var container = $('.kept-dice-container');
    container.empty();
    if (diceState.keptDice.length === 0) {
        container.append('<span style="color: var(--text-secondary); font-size: 13px;">尚無保留的骰子</span>');
        return;
    }
    diceState.keptDice.forEach(function(face) {
        container.append('<div class="kept-die">' + face + '</div>');
    });
}

function toggleDie(index) {
    if (diceState.waitingForKeep) return;

    var pos = diceState.selectedIndices.indexOf(index);
    if (pos === -1) {
        diceState.selectedIndices.push(index);
    } else {
        diceState.selectedIndices.splice(pos, 1);
    }

    // 更新 UI
    $('.die').each(function() {
        var i = parseInt($(this).attr('data-index'));
        $(this).toggleClass('selected', diceState.selectedIndices.indexOf(i) !== -1);
    });

    updateCostDisplay();
}

function updateCostDisplay() {
    var count = diceState.selectedIndices.length;
    var cost = count > 1 ? count - 1 : 0;
    var text = '保留 ' + count + ' 顆';
    if (count === 0) {
        text = '請至少選擇 1 顆骰子';
    } else if (cost > 0) {
        text += '，費用 <span class="cost-value">$' + cost + '</span>';
    } else {
        text += '（免費）';
    }
    $('.cost-display').html(text);
}

function confirmKeep() {
    if (diceState.waitingForKeep) return;

    var count = diceState.selectedIndices.length;

    if (count === 0) {
        appendChat('至少要保留 1 顆骰子！', 'system');
        return;
    }

    var cost = count > 1 ? count - 1 : 0;

    if (diceState.myMoney < cost) {
        appendChat('金錢不足！', 'system');
        return;
    }

    diceState.waitingForKeep = true;
    diceState.myMoney -= cost;

    // 更新 keptDice（本地預覽）
    diceState.selectedIndices.forEach(function(idx) {
        diceState.keptDice.push(diceState.currentDice[idx]);
    });

    ws.send(JSON.stringify({
        type: "dice_keepDice",
        kept: diceState.selectedIndices,
    }));

    // 顯示等待
    $('#btn_confirmKeep').prop('disabled', true);
    $('.waiting-overlay').addClass('show');
    renderKeptDice();
}

function renderAllHands(hands) {
    var container = $('.hand-result');
    container.show();
    var html = '<h3>所有玩家的手牌</h3><div class="final-hands">';
    for (var name in hands) {
        html += '<div class="final-hand">';
        html += '<div class="player-name">' + escapeHtml(name) + '</div>';
        html += '<div class="hand-dice">';
        hands[name].forEach(function(face) {
            html += '<div class="mini-die">' + face + '</div>';
        });
        html += '</div></div>';
    }
    html += '</div>';
    container.html(html);
}

function appendChat(text, className) {
    var cls = className ? ' class="' + className + '"' : '';
    $('#diceChatLog').append('<div' + cls + '>' + text + '</div>');
    var log = document.getElementById('diceChatLog');
    log.scrollTop = log.scrollHeight;
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function startDiceGame() {
    ws.send(JSON.stringify({ type: "dice_startGame" }));
}

function goBack() {
    window.location.href = '/';
}
