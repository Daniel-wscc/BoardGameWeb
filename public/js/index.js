/* The browser renders server decisions; it never applies game rules locally. */
const roleNames=['調查官','長老','刺客','弄臣','煉金術師','靈喻者','衛士','狂戰士','法師','舞妓'];
const tokenNames={B:'藍色',R:'紅色',N:'未知'};
let nickname='', gameView=null, selection=null, pending=false, lastEvent='', roomUsers=null;
const protocol=location.protocol==='https:'?'wss://':'ws://';
const local=location.hostname==='localhost'||location.hostname==='127.0.0.1';
const el=id=>document.getElementById(id);
function show(id,visible){el(id).hidden=!visible;}
// --- connection: auto-reconnect and seat resume (the seat token lives only in this tab's sessionStorage) ---
const SESSION_KEY='bgw.knife.session', RECONNECT_MAX=20;
let ws=null, reconnectTimer=null, reconnectTries=0, noReconnect=false;
function loadSession(){try{const s=JSON.parse(sessionStorage.getItem(SESSION_KEY));return s&&typeof s.id==='string'&&typeof s.token==='string'?s:null;}catch{return null;}}
function saveSession(s){try{sessionStorage.setItem(SESSION_KEY,JSON.stringify(s));}catch{}}
function clearSession(){try{sessionStorage.removeItem(SESSION_KEY);}catch{}}
function connect(){
    clearTimeout(reconnectTimer);
    const sock=new WebSocket(protocol+location.hostname+(local?':3000':''));
    ws=sock;
    sock.onopen=()=>{
        if(sock!==ws)return;
        reconnectTries=0;
        const session=loadSession();
        if(session){nickname=session.id;el('nickError').textContent='正在恢復連線…';send('resume',{id:session.id,token:session.token});}
    };
    sock.onmessage=event=>{if(sock===ws)handleMessage(event);};
    sock.onclose=()=>{if(sock===ws)handleClose();};
}
function scheduleReconnect(){
    if(noReconnect)return;
    if(++reconnectTries>RECONNECT_MAX){el('action-error').textContent='無法連線到伺服器，請檢查網路後重新整理頁面';return;}
    el('action-error').textContent='連線中斷，正在重新連線…（'+reconnectTries+'）';
    clearTimeout(reconnectTimer);reconnectTimer=setTimeout(connect,Math.min(1000*reconnectTries,5000));
}
document.addEventListener('visibilitychange',()=>{
    // Phones close sockets in the background; come back immediately instead of waiting out the backoff.
    if(document.visibilityState==='visible'&&!noReconnect&&(!ws||ws.readyState>1)){reconnectTries=0;connect();}
});
function send(type,extra={}) {if(ws&&ws.readyState===1)ws.send(JSON.stringify({type,...extra}));}
function Set_Nickname(){
    const value=el('input_Nickname').value.trim();
    if(!value || /\s/.test(value)||value.replace(/[^\x00-\xff]/g,'OO').length>10){el('nickError').textContent='名字限 10 個英數字或 5 個中文字，不含空白';return;}
    if(!ws||ws.readyState!==1){el('nickError').textContent='尚未連線，請稍後重試';return;}
    nickname=value;show('nickWrap',false);show('gameSelectWrap',true);
}
function selectGame(type){
    if(type==='dice'){location.href='/dice.html?name='+encodeURIComponent(nickname);return;}
    send('login',{id:nickname,gameType:'knife'});
}
function StartGame(){send('startGame');}
function submitAction(action,extra={}){
    if(pending||!gameView)return;
    el('action-error').textContent='';pending=true;send('knifeAction',{gameId:gameView.gameId,revision:gameView.revision,action,...extra});
    el('decision-actions').querySelectorAll('button').forEach(b=>b.disabled=true);
}
function button(label,handler,parent=el('decision-actions')){
    const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=handler;parent.appendChild(b);return b;
}
function targetClick(id){
    if(!selection||pending||!selection.targets.includes(id))return;
    if(selection.action!=='ability')return submitAction(selection.action,{target:id});
    const at=selection.chosen.indexOf(id);
    if(at>=0)selection.chosen.splice(at,1);
    else if(selection.chosen.length<selection.count)selection.chosen.push(id);
    renderActions();
}
function renderActions(){
    const box=el('decision-actions');box.replaceChildren();
    document.querySelectorAll('.player').forEach(p=>{p.classList.remove('eligible','selected');p.setAttribute('aria-disabled','true');});
    if(!gameView)return;
    if(selection){
        const ability=selection.action==='ability';
        const labels={attack:'攻擊',pass:'傳刀',accept:'接受干涉'};
        el('decision-title').textContent=ability?(selection.rank===0?'先選真詛咒對象，再選假詛咒對象':'選擇能力目標'):'選擇'+labels[selection.action]+'對象';
        selection.targets.forEach(id=>{
            const chosen=selection.chosen?.includes(id);
            const prefix=chosen?(selection.rank===0&&selection.chosen[0]===id?'真詛咒：':'已選：'):'';
            const b=button(prefix+id,()=>targetClick(id));b.setAttribute('aria-pressed',String(!!chosen));
            const card=el('player'+gameView.players.findIndex(p=>p.id===id));
            card.classList.add('eligible');card.setAttribute('aria-disabled','false');if(chosen)card.classList.add('selected');
        });
        if(ability){
            if(selection.rank===4){
                selection.modes.forEach(mode=>button(mode==='Heal'?'治療一點傷害':'造成一點傷害',()=>submitAction('ability',{targets:selection.chosen,mode})).disabled=selection.chosen.length!==1);
            }else button('確認使用（'+selection.chosen.length+'/'+selection.count+'）',()=>submitAction('ability',{targets:selection.chosen})).disabled=selection.chosen.length!==selection.count;
        }
        button('返回',()=>{selection=null;renderActions();});return;
    }
    const titles={turn:'選擇行動',defend:'承受攻擊或請求干涉',reveal:'選擇揭露的指示物',ability:'是否使用角色能力？',heal:'選擇治療的傷口',ended:gameView.event};
    el('decision-title').textContent=gameView.actions.length?titles[gameView.phase.type]:'等待 '+(gameView.phase.actor||'')+' 操作';
    if(gameView.actions.some(a=>a.action==='intervene'))el('decision-title').textContent='是否替對方承受傷害？';
    if(gameView.status==='ended')el('decision-title').textContent=gameView.event;
    const labels={pass:'跳過並傳刀',attack:'攻擊',bear:'自行承受',help:'請求干涉',intervene:'提出干涉',skip:'不干涉',accept:'接受干涉',decline:'不使用能力',ability:'使用能力'};
    gameView.actions.forEach(a=>{
        if(a.action==='reveal'){
            a.options.forEach(o=>button(o.slot===0?'揭露等級 '+roleNames[Number(gameView.role[1])]:'揭露'+tokenNames[o.token]+'陣營（'+o.slot+'）',()=>submitAction('reveal',o)));return;
        }
        if(a.action==='heal'){
            const me=gameView.players.find(p=>p.id===nickname);
            a.slots.forEach(slot=>button(slot===0?'治療等級傷口':'治療'+tokenNames[me.tokens[slot]]+'陣營傷口',()=>submitAction('heal',{slot})));return;
        }
        const b=button(labels[a.action],()=>{
            if(a.targets){selection={...a,chosen:[]};renderActions();}
            else submitAction(a.action);
        });
        if(a.targets&&!a.targets.length)b.disabled=true;
    });
    if(gameView.intervention){
        // Everyone can see who has answered the call for help.
        const names={pending:'等待中',declined:'不干涉',offered:'提出干涉'};
        const line=document.createElement('p');line.id='intervention-status';
        line.textContent='干涉回應：'+gameView.intervention.map(x=>x.id+' '+names[x.status]).join('、');
        box.appendChild(line);
    }
}
function renderState(view){
    // Clear all local choices when an authoritative state arrives, including errors.
    const previous=gameView;
    gameView=view;selection=null;pending=false;
    show('nickWrap',false);show('gameSelectWrap',false);show('contentWrap',true);
    show('btn_start',view.status==='ended'&&(roomUsers?roomUsers[0]:view.players[0].id)===nickname);
    if(view.spectator)el('my-role').textContent='你正在觀戰（沒有座位；本局結束後加入下一局）'+(view.trueCurse?'｜真詛咒：'+view.trueCurse:'');
    else el('my-role').textContent='你的角色：'+(view.role[1]==='0'?'獨立陣營':view.role[0]==='B'?'藍隊':'紅隊')+'・'+roleNames[Number(view.role[1])]+(view.trueCurse?'｜真詛咒：'+view.trueCurse:'');
    statusBase=view.status==='ended'?view.event:'持刀者：'+view.holder+'｜'+view.event;
    el('game-status').textContent=statusBase;
    hostId=view.host;renderPlayers(view.players,view.spectators);applyTimer(view.timer);applyAway(view.away);
    view.players.forEach((p,i)=>{
        const card=el('player'+i), known=p.role||(p.id===nickname?view.role:(Object.hasOwn(view.known,p.id)?view.known[p.id]:null));
        card.querySelector('.card').src='./img/'+(known|| (view.clue&&view.clue.id===p.id?'card-'+view.clue.team:'card-back'))+'.png';
        card.querySelector('.knife').src='./img/'+(view.holder===p.id?'knife':'knife-back')+'.png';
        p.tokens.forEach((token,slot)=>{
            const mark=card.querySelector('.selection'+(slot+1));
            mark.style.backgroundImage=token?'url("./img/'+(slot===0?'skill-':'expose-')+token+'.png")':'none';
            mark.title=token?(slot===0?'等級 '+token:tokenNames[token]+'陣營'):'未揭露';
        });
        const items=[p.quill?'leader':null,p.shields[0]?p.shields[0]+'-guard':null,p.sword?p.sword+'-sword':null,p.staff?'magic':null,p.fan?'fan':null,p.cursed?'curse':null];
        const descriptions=['族長改由最大數字角色擔任',p.shields.length?'盾牌保護：'+p.shields.join('、'):'','守護中','法杖：陣營指示物改為未知','折扇：不能接受干涉','詛咒：結束時揭曉'];
        items.forEach((item,j)=>{
            const mark=card.querySelector('.item'+(j+1));
            // A player protected by both guardians shows both coloured shields in the one shield slot.
            const both=j===1&&p.shields.length>1;
            mark.style.backgroundImage=both?p.shields.map(c=>'url("./img/'+c+'-guard.png")').join(','):item?'url("./img/'+item+'.png")':'none';
            mark.style.backgroundSize=both?'68% 68%':'';mark.style.backgroundPosition=both?'left top, right bottom':'';mark.style.backgroundRepeat=both?'no-repeat':'';
            mark.title=item?descriptions[j]:'';
        });
    });
    renderActions();
    if(previous?.gameId!==view.gameId || (view.actions.length && !previous?.actions.length))el('game-controls').scrollIntoView({block:'start'});
    const key=view.gameId+':'+view.revision;
    if(key!==lastEvent){appendChat(view.event);lastEvent=key;}
}
// Players who dropped mid-match: shown as offline with the seconds they have left (server sends remaining ms).
// The turn clock and idle marks ride on the same once-a-second repaint.
let statusBase='', awayUntil={}, awayTicker=null, hostId=null, timerCfg=null, clockInfo=null, idleIds=[];
function applyAway(away){
    const now=Date.now();awayUntil={};
    for(const [id,ms] of Object.entries(away||{}))awayUntil[id]=now+Number(ms);
    refreshTicker();paintAway();
}
function applyTimer(timer){
    if(!timer)return;
    const now=Date.now();
    clockInfo=timer.clock?{actor:timer.clock.actor,until:now+Number(timer.clock.remainingMs),paused:!!timer.clock.paused}:null;
    idleIds=timer.idle||[];
    setTimerCfg(timer);
}
function setTimerCfg(timer){
    timerCfg={enabled:!!timer.enabled,main:timer.main,short:timer.short};
    const panel=el('timer-settings');
    if(panel){
        panel.hidden=hostId!==nickname;
        const fill=(id,fn)=>{const input=el(id);if(input&&document.activeElement!==input)fn(input);};
        fill('timer-enabled',i=>{i.checked=timerCfg.enabled;});fill('timer-main',i=>{i.value=timerCfg.main;});fill('timer-short',i=>{i.value=timerCfg.short;});
    }
}
function applyTimerSettings(){
    send('setTimer',{enabled:el('timer-enabled').checked,main:Number(el('timer-main').value),short:Number(el('timer-short').value)});
}
function refreshTicker(){
    const needed=Object.keys(awayUntil).length>0||!!clockInfo;
    if(needed&&!awayTicker)awayTicker=setInterval(paintAway,1000);
    else if(!needed&&awayTicker){clearInterval(awayTicker);awayTicker=null;}
}
function clearAwayNotice(){awayUntil={};clockInfo=null;idleIds=[];refreshTicker();}
function paintAway(){
    gameView?.players.forEach((p,i)=>{const name=el('player'+i)?.querySelector('.nickname');if(name)name.textContent=p.id+(awayUntil[p.id]?'（離線）':idleIds.includes(p.id)?'（閒置）':'');});
    if(!gameView)return;
    const notice=Object.keys(awayUntil).map(id=>id+' 離線中，'+Math.max(0,Math.ceil((awayUntil[id]-Date.now())/1000))+' 秒內未回來'+(gameView.status==='ended'?'將移出房間':'將取消本局')).join('；');
    let clock='';
    if(gameView.status==='playing'&&clockInfo)clock=clockInfo.paused?clockInfo.actor+' 離線，計時暫停':clockInfo.actor+' 剩 '+Math.max(0,Math.ceil((clockInfo.until-Date.now())/1000))+' 秒';
    el('game-status').textContent=statusBase+(notice?'｜'+notice:'')+(clock?'｜'+clock:'');
}
function renderOnlineList(ids){
    const list=el('onlineList').contentDocument?.body;
    if(list){list.replaceChildren();ids.forEach(id=>{const d=document.createElement('div');d.textContent=id;list.appendChild(d);});styleFrame(list);}
}
function roster(msg){
    // Someone joined or left while a finished match is on screen: update the list only, never the results.
    roomUsers=msg.user.slice();
    if(gameView?.status!=='ended'){lobby(msg);return;}
    hostId=roomUsers[0];show('btn_start',hostId===nickname);if(timerCfg)setTimerCfg(timerCfg);
    renderOnlineList(roomUsers);
    if(msg.text)appendChat(decodeText(msg.text));
}
function renderPlayers(players,watchers=[]){
    document.querySelectorAll('.player').forEach((card,i)=>{
        card.hidden=!players[i];
        if(players[i])card.querySelector('.nickname').textContent=players[i].id;
    });
    renderOnlineList(players.map(p=>p.id).concat(watchers.map(id=>id+'（觀戰）')));
}
function styleFrame(body){body.style.cssText='background:#12121f;color:#e8d5b7;font:16px sans-serif;line-height:1.7;overflow-wrap:anywhere;padding:8px';}
function appendChat(text){const body=el('chatbox').contentDocument?.body;if(!body)return;styleFrame(body);const row=document.createElement('div');row.textContent=text;body.appendChild(row);el('chatbox').contentWindow.scrollTo(0,body.scrollHeight);}
function lobby(msg){
    gameView=null;selection=null;pending=false;lastEvent='';roomUsers=msg.user.slice();hostId=msg.user[0];clearAwayNotice();if(timerCfg)setTimerCfg(timerCfg);
    show('nickWrap',false);show('gameSelectWrap',false);show('contentWrap',true);
    show('btn_start',msg.user.length>=6&&msg.user[0]===nickname);
    el('my-role').textContent='等待分配角色';el('game-status').textContent='房間人數：'+msg.user.length+'/12（至少 6 人）';
    el('decision-title').textContent='等待房主開始';el('decision-actions').replaceChildren();
    document.querySelectorAll('.player').forEach(card=>{
        card.classList.remove('eligible','selected');card.setAttribute('aria-disabled','true');
        card.querySelectorAll('span').forEach(mark=>{mark.style.backgroundImage='none';mark.title='';});
        card.querySelector('.card').src='./img/card-back.png';card.querySelector('.knife').src='./img/knife-back.png';
    });
    renderPlayers(msg.user.map(id=>({id})));if(msg.text)appendChat(decodeText(msg.text));
}
function decodeText(text){const d=document.createElement('textarea');d.innerHTML=text;return d.value;}
function Send_Chat(){const input=el('input_chat');if(input.value.trim()){send('message',{text:input.value});input.value='';}}
function sound(index){send('sound',{text:['水啦','爽啦','然後，將匕首交給他','I Got You Homie'][index-1]});show('menu',false);}
function playSound(name){const audio=new Audio('./sounds/'+name+'.wav');audio.volume=.2;audio.play().catch(()=>{});}
function playerbeenClick(card){const i=Number(card.id.slice(6));if(gameView?.players[i])targetClick(gameView.players[i].id);}
