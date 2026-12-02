const { broadcast, escapeHtml } = require('../utils/broadcast');
module.exports = function(wss,ws,data,msg) {
    if(ws.id || ws.gameType)return ws.send(JSON.stringify({type:'actionError',text:'此連線已加入房間'}));
    if(msg.gameType && msg.gameType!=='knife')return;
    if(data.gameState===1)return ws.send(JSON.stringify({type:'alreadyStart'}));
    if(typeof msg.id!=='string'||!msg.id.trim()||msg.id.replace(/[^\x00-\xff]/g,'OO').length>10||/\s/.test(msg.id))
        return ws.send(JSON.stringify({type:'loginError',text:'名字限 10 個英數字或 5 個中文字，不含空白'}));
    if(data.userList.includes(msg.id))return ws.send(JSON.stringify({type:'duplicateName',text:'名稱已被使用'}));
    if(data.userList.length>=12)return ws.send(JSON.stringify({type:'loginError',text:'房間已滿（最多 12 人）'}));
    // A new member after a finished match returns the room to the lobby.
    data.gameState=0;data.knife=null;
    data.userList.push(msg.id);ws.id=msg.id;ws.gameType='knife';
    broadcast(wss,{type:'welcome',user:data.userList,gameState:0,text:escapeHtml(ws.id)+' 加入房間',id:'系統訊息',date:Date.now()},'knife');
};
