//import express 和 ws 套件
const express = require('express')
const http = require('http');
// const fs = require('fs');
const SocketServer = require('ws').Server

//指定開啟的 port
const PORT = 3000

// 用 NAS 的反向代理處理 SSL，後端直接用一般的 HTTP
// const privateKey = fs.readFileSync('./CA/privkey.pem', 'utf8');
// const certificate = fs.readFileSync('./CA/cert.pem', 'utf8');
// const ca = fs.readFileSync('./CA/chain.pem', 'utf8'); // (可選) 有時需要中介憑證

// const credentials = { key: privateKey, cert: certificate, ca: ca };

//創建 express 的物件，並綁定及監聽 3000 port ，且設定開啟後在 console 中提示
// const server = express()
//     .listen(PORT, () => console.log(`Listening on ${PORT}`))
const path = require('path');
const app = express();
// 設置靜態文件目錄
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app).listen(PORT, () => console.log(`Listening on ${PORT}`));
//將 express 交給 SocketServer 開啟 WebSocket 的服務
const wss = new SocketServer({ server });

var games = new Map();

function createGameData(gameType) {
	if (gameType === 'dice') {
		return {
			gameType: 'dice',
			userList: [],
			gameState: 0,        // 0=等待, 1=擲骰中
			players: {},         // { name: { money, nuggets, properties, storeCards, keptDice, currentDice } }
			goldMine: 30,
			bank: 3,
			stagecoach: 0,
			round: 0,
			rollNumber: 0,       // 目前第幾輪擲骰 (1~5)
			playersReady: [],    // 已選完保留的玩家
		};
	}
	return {
		gameType: 'knife',
		userList: [],
		blueTeam: [],
		redTeam: [],
		neutral: [],
		gameState: 0,
		shuffle: [],
		haveKnife: "",
		purpleBeenUsed: false,
	};
}

function getOrCreateGame(gameType) {
	if (!games.has(gameType)) {
		games.set(gameType, createGameData(gameType));
	}
	return games.get(gameType);
}

function gameInitial(gameType) {
	var gameData = games.get(gameType);
	if (gameData) {
		gameData.blueTeam = [];
		gameData.redTeam = [];
		gameData.neutral = [];
		gameData.gameState = 0;
		gameData.shuffle = [];
		gameData.purpleBeenUsed = false;
		gameData.haveKnife = "";
	}
}
module.exports = { gameInitial, getOrCreateGame };
const messageHandlers = require('./messageHandler');
// messageHandlers.userList = userList;
// messageHandlers.gameState = gameState;

wss.on('connection',function connection(ws){
    ws.onmessage = function(receivedData) {
        var msg = JSON.parse(receivedData.data);
        var messageType = msg.type;
        console.log(msg);

        // login 訊息特殊處理：設定 gameType 後取得對應 gameData
        if (messageType === 'login') {
            messageHandlers[messageType](wss, ws, getOrCreateGame(msg.gameType || 'knife'), msg);
            return;
        }
        if (messageType === 'dice_login') {
            messageHandlers[messageType](wss, ws, getOrCreateGame('dice'), msg);
            return;
        }

        // 其餘訊息：根據 ws.gameType 取得對應 gameData
        if (Object.prototype.hasOwnProperty.call(messageHandlers, messageType)) {
            var gameData = ws.gameType ? games.get(ws.gameType) : null;
            if (gameData) {
                messageHandlers[messageType](wss, ws, gameData, msg);
            }
        }
		else {
            console.warn("Unknown message type:", messageType);
		}
    }

    ws.on('close', () => {
        if (!ws.gameType) return;
        var gameData = games.get(ws.gameType);
        if (!gameData) return;

        if (gameData.userList.indexOf(ws.id) != -1) {
            gameData.gameState = 0;
            gameInitial(ws.gameType);
            gameData.userList.splice(gameData.userList.indexOf(ws.id), 1);

            var leave = {
                type: "disconnect",
                text: ws.id + " 離開了房間",
                user: gameData.userList,
                id: '系統訊息',
                date: Date.now()
            };
            // 只廣播給同頻道的玩家
            wss.clients.forEach(client => {
                if (client.gameType === ws.gameType) {
                    client.send(JSON.stringify(leave));
                }
            });
            console.log(ws.id + ' Close connected from channel: ' + ws.gameType);

            // 清理空房間
            if (gameData.userList.length === 0) {
                games.delete(ws.gameType);
            }
        }
    });
});