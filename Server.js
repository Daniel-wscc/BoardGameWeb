'use strict';
const express=require('express');
const http=require('http');
const {WebSocketServer}=require('ws');
const path=require('path');
const handlers=require('./messageHandler');
const knife=require('./BloodBound/transport');
const presence=require('./BloodBound/presence');
const turnTimer=require('./BloodBound/turnTimer');
const {broadcast,escapeHtml}=require('./utils/broadcast');
const HEARTBEAT_MS=25000;   // ws ping interval; keeps idle proxies from dropping quiet connections
const GRACE_MS=60000;       // how long a dropped Blood Bound player may take to come back mid-match
function initialData(gameType){
    if(gameType==='dice')return {gameType,userList:[],gameState:0,players:{},goldMine:30,bank:3,stagecoach:0,round:0,rollNumber:0,playersReady:[]};
    return {gameType:'knife',userList:[],gameState:0,knife:null,haveKnife:'',spectators:[],away:Object.create(null),tokens:Object.create(null)};
}
function createGameServer(options={}){
    const heartbeatMs=options.heartbeatMs??HEARTBEAT_MS,graceMs=options.graceMs??GRACE_MS,clockTickMs=options.clockTickMs??250;
    const app=express();app.use(express.static(path.join(__dirname,'public')));
    const server=http.createServer(app),wss=new WebSocketServer({server,maxPayload:16384}),games=new Map(),awayTimers=new Map();
    function game(type){if(!games.has(type))games.set(type,initialData(type));return games.get(type);}
    const sendJson=(ws,msg)=>{if(ws.readyState===1)ws.send(JSON.stringify(msg));};
    // Drop sockets that stopped answering pings so their seat starts its grace period instead of lingering.
    const heartbeat=setInterval(()=>{
        wss.clients.forEach(client=>{
            if(client.isAlive===false){client.terminate();return;}
            client.isAlive=false;
            try{client.ping();}catch{client.terminate();}
        });
    },heartbeatMs);
    heartbeat.unref();
    // Turn clock: plays the default action for whoever ran out of time (see BloodBound/turnTimer.js).
    const clockTick=setInterval(()=>{const data=games.get('knife');if(data?.knife&&data.gameState===1)knife.expire(wss,data);},clockTickMs);
    clockTick.unref();
    wss.on('close',()=>{clearInterval(heartbeat);clearInterval(clockTick);awayTimers.forEach(clearTimeout);awayTimers.clear();});

    function clearAway(data,id){clearTimeout(awayTimers.get(id));awayTimers.delete(id);if(data.away)delete data.away[id];}
    function clearAllAway(){awayTimers.forEach(clearTimeout);awayTimers.clear();}
    function roster(data,text,type='roster'){
        broadcast(wss,{type,text:escapeHtml(text),user:data.userList.slice(),gameState:data.gameState,id:'系統訊息',date:Date.now()},'knife');
    }
    // Back to an empty lobby for whoever is still connected (the old "someone left" behaviour).
    function cancelMatch(data,gone,text){
        clearAllAway();
        const users=data.userList.filter(id=>!gone.has(id)),fresh=initialData('knife');
        gone.forEach(id=>presence.revoke(data,id));
        fresh.userList=users;fresh.spectators=data.spectators.slice();if(data.timer)fresh.timer={...data.timer};
        knife.promoteSpectators(wss,fresh,false);
        presence.keepTokens(data,fresh,[...fresh.userList,...fresh.spectators]);
        games.set('knife',fresh);
        if(!fresh.userList.length){games.delete('knife');return;}
        roster(fresh,text,'disconnect');
    }
    // After the match ended nobody is disturbed: a leaver is just removed from the roster.
    function leaveQuietly(data,id){
        clearAway(data,id);presence.revoke(data,id);if(data.idle)delete data.idle[id];
        data.userList=data.userList.filter(u=>u!==id);
        if(!data.userList.length&&!data.spectators.length){games.delete('knife');return;}
        knife.promoteSpectators(wss,data,false);
        roster(data,id+' 離開房間');
    }
    function awayExpired(id){
        awayTimers.delete(id);
        const data=games.get('knife');
        if(!data?.away||!(id in data.away))return;
        if(data.gameState===1)cancelMatch(data,new Set(Object.keys(data.away)),id+' 離線超過 '+Math.round(graceMs/1000)+' 秒，本局已取消');
        else leaveQuietly(data,id);
    }
    function markAway(data,id){
        clearTimeout(awayTimers.get(id));
        data.away[id]=Date.now()+graceMs;
        const timer=setTimeout(()=>awayExpired(id),graceMs);timer.unref?.();awayTimers.set(id,timer);
        knife.publish(wss,data);
    }
    // A returning socket proves its seat with the private token; the name alone is never enough.
    function resume(ws,msg){
        const data=games.get('knife');
        const spectating=data?.spectators?.includes(msg.id);
        if(!data||!(data.userList.includes(msg.id)||spectating)||!presence.verify(data,msg.id,msg.token)){sendJson(ws,{type:'resumeFailed',text:'無法恢復連線，請重新加入房間'});return;}
        for(const old of wss.clients){
            if(old!==ws&&old.gameType==='knife'&&old.id===msg.id){old.superseded=true;sendJson(old,{type:'replaced'});old.terminate();}
        }
        clearAway(data,msg.id);
        ws.id=msg.id;ws.gameType='knife';ws.isAlive=true;
        sendJson(ws,{type:'timerSettings',timer:turnTimer.view(data)});
        if(data.knife&&(spectating||knife.seated(data,msg.id)))knife.publish(wss,data);
        else sendJson(ws,{type:'welcome',user:data.userList.slice(),gameState:data.gameState,id:'系統訊息',date:Date.now()});
    }
    wss.on('connection',ws=>{
        ws.isAlive=true;
        ws.on('pong',()=>{ws.isAlive=true;});
        ws.on('error',()=>{});
        ws.on('message',raw=>{
            ws.isAlive=true;
            let msg;try{msg=JSON.parse(raw);}catch{return;}
            if(!msg||typeof msg.type!=='string')return;
            const type=msg.type;
            if(type==='resume'){
                if(ws.id||ws.gameType)return;
                resume(ws,msg);return;
            }
            if(type==='login'||type==='dice_login'){
                if(ws.id||ws.gameType)return;
                if(type==='login'&&msg.gameType&&msg.gameType!=='knife')return;
                if(typeof msg.id!=='string'||!msg.id.trim()||msg.id.length>40)return;
                handlers[type](wss,ws,game(type==='dice_login'?'dice':'knife'),msg);return;
            }
            const data=games.get(ws.gameType);
            if(!data||!ws.id||!data.userList.includes(ws.id)||!Object.hasOwn(handlers,type))return;
            if(type.startsWith('dice_')?ws.gameType!=='dice':ws.gameType!=='knife')return;
            handlers[type](wss,ws,data,msg);
        });
        ws.on('close',()=>{
            const data=games.get(ws.gameType);if(!data||ws.superseded)return;
            if(ws.gameType==='knife'&&data.spectators?.includes(ws.id)){
                // Watchers hold no seat: leaving never starts a grace period or cancels anything.
                data.spectators=data.spectators.filter(id=>id!==ws.id);presence.revoke(data,ws.id);
                if(data.knife&&data.gameState===1)knife.publish(wss,data);
                return;
            }
            if(!data.userList.includes(ws.id))return;
            if(ws.gameType==='knife'){
                // Mid-match drops keep the seat for a grace period; the match is only cancelled if they never return.
                if(data.gameState===1&&data.knife){markAway(data,ws.id);return;}
                if(data.gameState===2){leaveQuietly(data,ws.id);return;}
            }
            // Lobby (and Dice Town): existing behaviour, a disconnect resets the room for the others.
            const users=data.userList.filter(id=>id!==ws.id),fresh=initialData(ws.gameType);
            fresh.userList=users;
            if(ws.gameType==='knife'){fresh.spectators=data.spectators.slice();if(data.timer)fresh.timer={...data.timer};}
            if(ws.gameType==='dice')fresh.players=Object.fromEntries(users.map(id=>[id,data.players[id]]));
            else{presence.revoke(data,ws.id);presence.keepTokens(data,fresh,users);}
            games.set(ws.gameType,fresh);
            broadcast(wss,{type:'disconnect',text:escapeHtml(ws.id)+' 離開房間，本局已取消',user:users,gameState:0,id:'系統訊息',date:Date.now()},ws.gameType);
            if(!users.length)games.delete(ws.gameType);
        });
    });
    return {server,wss,games};
}
if(require.main===module){const {server}=createGameServer();const port=Number(process.env.PORT)||3000;server.listen(port,()=>console.log('Listening on '+port));}
module.exports={createGameServer};
