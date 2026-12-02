const { broadcast, escapeHtml } = require('../utils/broadcast');
module.exports = function(wss,ws,data,msg) {
    if(!ws.id || !data.userList.includes(ws.id))return;
    if(msg.type!=='message'&&msg.type!=='sound')return;
    if(typeof msg.text!=='string'||!msg.text.trim()||msg.text.length>1000)return;
    if(msg.type==='sound'&&!['水啦','爽啦','然後，將匕首交給他','I Got You Homie'].includes(msg.text))return;
    broadcast(wss,{type:msg.type,text:msg.type==='sound'?msg.text:escapeHtml(msg.text),id:escapeHtml(ws.id),date:Date.now()},ws.gameType);
};
