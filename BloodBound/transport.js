'use strict';
const engine = require('./engine');
function send(ws,msg) { if(ws.readyState===undefined||ws.readyState===1)ws.send(JSON.stringify(msg)); }
function member(ws,data) {return ws.gameType==='knife'&&data.userList.includes(ws.id);}
function publish(wss,data) {
    data.haveKnife=data.knife.holder;
    data.gameState=data.knife.status==='playing'?1:2;
    wss.clients.forEach(client=>{if(member(client,data))send(client,engine.viewFor(data.knife,client.id));});
}
function error(ws,text) {send(ws,{type:'actionError',text});}
function start(wss,ws,data) {
    if(!member(ws,data)||ws.id!==data.userList[0])return error(ws,'只有房主可以開始遊戲');
    if(data.gameState===1)return error(ws,'遊戲已經開始');
    if(data.userList.length<6||data.userList.length>12)return error(ws,'需要 6–12 位玩家');
    data.knife=engine.create(data.userList);
    publish(wss,data);
}
function action(wss,ws,data,msg) {
    if(!member(ws,data)||!data.knife)return error(ws,'尚未加入遊戲');
    try {engine.act(data.knife,ws.id,msg);publish(wss,data);}
    catch(e) {error(ws,e.message);send(ws,engine.viewFor(data.knife,ws.id));}
}
function reject(wss,ws) {error(ws,'舊版操作已停用，請重新整理頁面');}
module.exports={start,action,publish,reject,send};
