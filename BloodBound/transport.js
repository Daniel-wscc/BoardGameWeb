'use strict';
const engine = require('./engine');
const presence = require('./presence');
const turnTimer = require('./turnTimer');
const { broadcast, escapeHtml } = require('../utils/broadcast');
const MAX_PLAYERS = 12, MAX_SPECTATORS = 20;
function send(ws,msg) { if(ws.readyState===undefined||ws.readyState===1)ws.send(JSON.stringify(msg)); }
function member(ws,data) {return ws.gameType==='knife'&&data.userList.includes(ws.id);}
function watching(ws,data) {return ws.gameType==='knife'&&Boolean(data.spectators?.includes(ws.id));}
// A member who joined while the finished match was still on screen has no seat in it.
function seated(data,id) {return Boolean(data.knife)&&data.knife.players.some(p=>p.id===id);}
const shared = data => ({away:presence.awayList(data),spectators:(data.spectators||[]).slice(),host:data.userList[0],timer:turnTimer.view(data)});
function viewOf(data,id) {return {...engine.viewFor(data.knife,id),...shared(data)};}
function spectatorViewOf(data) {return {...engine.spectate(data.knife),...shared(data)};}
// Spectators join mid-match with no seat; once a match ends (or is cancelled) they take free seats for the next one.
function promoteSpectators(wss,data,announce=true) {
    const joined=[];
    while(data.spectators?.length&&data.userList.length<MAX_PLAYERS)joined.push(data.spectators.shift());
    data.userList.push(...joined);
    if(announce&&joined.length)broadcast(wss,{type:'roster',user:data.userList.slice(),gameState:data.gameState,text:escapeHtml(joined.join('、'))+' 加入房間，等待房主開始下一局',id:'系統訊息',date:Date.now()},'knife');
    return joined;
}
function publish(wss,data) {
    const wasPlaying=data.gameState===1;
    data.haveKnife=data.knife.holder;
    data.gameState=data.knife.status==='playing'?1:2;
    turnTimer.sync(data);
    wss.clients.forEach(client=>{
        if(member(client,data)&&seated(data,client.id))send(client,viewOf(data,client.id));
        else if(watching(client,data)||member(client,data))send(client,spectatorViewOf(data));
    });
    if(wasPlaying&&data.gameState===2)promoteSpectators(wss,data);
}
function error(ws,text) {send(ws,{type:'actionError',text});}
function start(wss,ws,data) {
    if(!member(ws,data)||ws.id!==data.userList[0])return error(ws,'只有房主可以開始遊戲');
    if(data.gameState===1)return error(ws,'遊戲已經開始');
    if(Object.keys(data.away||{}).length)return error(ws,'有玩家離線中，請等他回來或逾時移除後再開始');
    if(data.userList.length<6||data.userList.length>MAX_PLAYERS)return error(ws,'需要 6–12 位玩家');
    data.knife=engine.create(data.userList);data.idle={};data.clock=null;
    publish(wss,data);
}
function action(wss,ws,data,msg) {
    if(!member(ws,data)||!data.knife||!seated(data,ws.id))return error(ws,'尚未加入遊戲');
    try {engine.act(data.knife,ws.id,msg);turnTimer.noteManualAction(data,ws.id);publish(wss,data);}
    catch(e) {error(ws,e.message);send(ws,viewOf(data,ws.id));}
}
// Host-only: turn the clock off or change its lengths; the current phase gets a fresh clock.
function setTimer(wss,ws,data,msg) {
    if(!member(ws,data)||ws.id!==data.userList[0])return error(ws,'只有房主可以設定回合計時');
    const next=turnTimer.validate(msg);
    if(!next)return error(ws,'計時設定無效（一般 10–600 秒、揭露／治療／干涉 10–300 秒）');
    data.timer=next;data.clock=null;
    broadcast(wss,{type:'timerSettings',timer:turnTimer.view(data)},'knife');
    if(data.knife&&data.gameState===1)publish(wss,data);
}
// Called by the server's clock tick: plays the default action for a player who ran out of time.
function expire(wss,data) {
    if(data.gameState!==1||!turnTimer.tick(data))return false;
    publish(wss,data);return true;
}
function reject(wss,ws) {error(ws,'舊版操作已停用，請重新整理頁面');}
module.exports={start,action,publish,reject,send,seated,viewOf,spectatorViewOf,promoteSpectators,setTimer,expire,MAX_PLAYERS,MAX_SPECTATORS};
