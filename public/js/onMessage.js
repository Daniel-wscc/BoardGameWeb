ws.onmessage=function(event){
    let msg;try{msg=JSON.parse(event.data);}catch{return;}
    if(msg.type==='knifeState'){renderState(msg);return;}
    if(msg.type==='welcome'||msg.type==='disconnect'){lobby(msg);return;}
    if(['alreadyStart','duplicateName','loginError'].includes(msg.type)){
        show('contentWrap',false);show('gameSelectWrap',false);show('nickWrap',true);
        el('nickError').textContent=msg.text||'遊戲已開始，請等待下一局';return;
    }
    if(msg.type==='actionError'){pending=false;el('action-error').textContent=msg.text;return;}
    if(msg.type==='message'||msg.type==='sound')appendChat(decodeText(msg.id)+': '+decodeText(msg.text));
    if(msg.type==='sound')playSound(msg.text);
};
ws.onclose=function(){pending=true;selection=null;el('action-error').textContent='連線已中斷，請重新整理頁面加入房間';el('decision-actions').replaceChildren();show('btn_start',false);};
