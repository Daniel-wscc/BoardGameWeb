'use strict';
const express=require('express');
const http=require('http');
const {WebSocketServer}=require('ws');
const path=require('path');
const handlers=require('./messageHandler');
const {broadcast,escapeHtml}=require('./utils/broadcast');
function initialData(gameType){
    if(gameType==='dice')return {gameType,userList:[],gameState:0,players:{},goldMine:30,bank:3,stagecoach:0,round:0,rollNumber:0,playersReady:[]};
    return {gameType:'knife',userList:[],gameState:0,knife:null,haveKnife:''};
}
function createGameServer(){
    const app=express();app.use(express.static(path.join(__dirname,'public')));
    const server=http.createServer(app),wss=new WebSocketServer({server,maxPayload:16384}),games=new Map();
    function game(type){if(!games.has(type))games.set(type,initialData(type));return games.get(type);}
    wss.on('connection',ws=>{
        ws.on('message',raw=>{
            let msg;try{msg=JSON.parse(raw);}catch{return;}
            if(!msg||typeof msg.type!=='string')return;
            const type=msg.type;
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
            const data=games.get(ws.gameType);if(!data||!data.userList.includes(ws.id))return;
            // Existing product behavior: a disconnect aborts the match for everyone.
            const users=data.userList.filter(id=>id!==ws.id),fresh=initialData(ws.gameType);
            fresh.userList=users;
            if(ws.gameType==='dice')fresh.players=Object.fromEntries(users.map(id=>[id,data.players[id]]));
            games.set(ws.gameType,fresh);
            broadcast(wss,{type:'disconnect',text:escapeHtml(ws.id)+' 離開房間，本局已取消',user:users,gameState:0,id:'系統訊息',date:Date.now()},ws.gameType);
            if(!users.length)games.delete(ws.gameType);
        });
    });
    return {server,wss,games};
}
if(require.main===module){const {server}=createGameServer();const port=Number(process.env.PORT)||3000;server.listen(port,()=>console.log('Listening on '+port));}
module.exports={createGameServer};
