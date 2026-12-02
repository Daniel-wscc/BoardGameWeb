function handleMessage(event){
    let msg;try{msg=JSON.parse(event.data);}catch{return;}
    if(msg.type==='session'){saveSession({id:msg.id,token:msg.token,spectator:!!msg.spectator});return;}
    if(msg.type==='knifeState'){roomUsers=null;el('action-error').textContent='';renderState(msg);return;}
    if(msg.type==='timerSettings'){applyTimer(msg.timer);return;}
    if(msg.type==='roster'){roster(msg);return;}
    if(msg.type==='welcome'||msg.type==='disconnect'){lobby(msg);return;}
    if(msg.type==='resumeFailed'){
        // The seat is gone (match cancelled or grace period over) or the token is not valid: back to joining normally.
        const previous=loadSession();clearSession();gameView=null;pending=false;
        // A watcher holds no seat, so a dropped watcher just joins again under the same name.
        if(previous?.spectator){nickname=previous.id;send('login',{id:previous.id,gameType:'knife'});return;}
        show('contentWrap',false);show('gameSelectWrap',false);show('nickWrap',true);
        el('nickError').textContent=msg.text||'無法恢復連線，請重新加入房間';return;
    }
    if(msg.type==='replaced'){
        noReconnect=true;pending=true;selection=null;
        el('action-error').textContent='此帳號已在其他視窗登入，這個視窗已停用';el('decision-actions').replaceChildren();show('btn_start',false);return;
    }
    if(['alreadyStart','duplicateName','loginError'].includes(msg.type)){
        show('contentWrap',false);show('gameSelectWrap',false);show('nickWrap',true);
        el('nickError').textContent=msg.text||'遊戲已開始，請等待下一局';return;
    }
    if(msg.type==='actionError'){pending=false;el('action-error').textContent=msg.text;return;}
    if(msg.type==='message'||msg.type==='sound')appendChat(decodeText(msg.id)+': '+decodeText(msg.text));
    if(msg.type==='sound')playSound(msg.text);
}
function handleClose(){
    pending=true;selection=null;el('decision-actions').replaceChildren();show('btn_start',false);
    scheduleReconnect();
}
connect();
