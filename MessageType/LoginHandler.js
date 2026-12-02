const { broadcast, escapeHtml } = require('../utils/broadcast');
const presence = require('../BloodBound/presence');
const transport = require('../BloodBound/transport');
const turnTimer = require('../BloodBound/turnTimer');
module.exports = function(wss,ws,data,msg) {
    if(ws.id || ws.gameType)return ws.send(JSON.stringify({type:'actionError',text:'此連線已加入房間'}));
    if(msg.gameType && msg.gameType!=='knife')return;
    const spectators=data.spectators??=[];
    if(typeof msg.id!=='string'||!msg.id.trim()||msg.id.replace(/[^\x00-\xff]/g,'OO').length>10||/\s/.test(msg.id))
        return ws.send(JSON.stringify({type:'loginError',text:'名字限 10 個英數字或 5 個中文字，不含空白'}));
    if(data.userList.includes(msg.id)||spectators.includes(msg.id))return ws.send(JSON.stringify({type:'duplicateName',text:'名稱已被使用'}));
    // A match is running: the newcomer watches the public table, gets no seat, and takes one once the match ends.
    if(data.gameState===1){
        if(spectators.length>=transport.MAX_SPECTATORS)return ws.send(JSON.stringify({type:'loginError',text:'觀戰人數已滿'}));
        spectators.push(msg.id);ws.id=msg.id;ws.gameType='knife';
        ws.send(JSON.stringify({type:'session',id:msg.id,token:presence.issue(data,msg.id),spectator:true}));
        ws.send(JSON.stringify({type:'timerSettings',timer:turnTimer.view(data)}));
        transport.publish(wss,data);
        return;
    }
    if(data.userList.length>=transport.MAX_PLAYERS)return ws.send(JSON.stringify({type:'loginError',text:'房間已滿（最多 12 人）'}));
    // While a finished match is on screen (gameState 2) a newcomer only joins the roster; the result
    // and everyone else's view stay untouched until the host starts the next match.
    const waiting=data.gameState===2;
    if(!waiting){data.gameState=0;data.knife=null;}
    data.userList.push(msg.id);ws.id=msg.id;ws.gameType='knife';
    // Private seat token for reconnecting; never broadcast.
    ws.send(JSON.stringify({type:'session',id:msg.id,token:presence.issue(data,msg.id)}));
    ws.send(JSON.stringify({type:'timerSettings',timer:turnTimer.view(data)}));
    broadcast(wss,{type:waiting?'roster':'welcome',user:data.userList,gameState:data.gameState,text:escapeHtml(ws.id)+(waiting?' 加入房間，等待房主開始下一局':' 加入房間'),id:'系統訊息',date:Date.now()},'knife');
    if(waiting&&data.knife)ws.send(JSON.stringify(transport.spectatorViewOf(data)));
};
