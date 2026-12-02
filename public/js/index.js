/* The browser renders server decisions; it never applies game rules locally. */
const roleNames=['調查官','長老','刺客','弄臣','煉金術師','靈喻者','衛士','狂戰士','法師','舞妓'];
const tokenNames={B:'藍色',R:'紅色',N:'未知'};
let nickname='', gameView=null, selection=null, pending=false, lastEvent='';
const protocol=location.protocol==='https:'?'wss://':'ws://';
const local=location.hostname==='localhost'||location.hostname==='127.0.0.1';
const ws=new WebSocket(protocol+location.hostname+(local?':3000':''));
const el=id=>document.getElementById(id);
function show(id,visible){el(id).hidden=!visible;}
function send(type,extra={}) {if(ws.readyState===1)ws.send(JSON.stringify({type,...extra}));}
function Set_Nickname(){
    const value=el('input_Nickname').value.trim();
    if(!value || /\s/.test(value)||value.replace(/[^\x00-\xff]/g,'OO').length>10){el('nickError').textContent='名字限 10 個英數字或 5 個中文字，不含空白';return;}
    if(ws.readyState!==1){el('nickError').textContent='尚未連線，請稍後重試';return;}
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
    const labels={pass:'跳過並傳刀',attack:'攻擊',bear:'自行承受',help:'請求干涉',intervene:'提出干涉',accept:'接受干涉',decline:'不使用能力',ability:'使用能力'};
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
}
function renderState(view){
    // Clear all local choices when an authoritative state arrives, including errors.
    const previous=gameView;
    gameView=view;selection=null;pending=false;
    show('nickWrap',false);show('gameSelectWrap',false);show('contentWrap',true);
    show('btn_start',view.status==='ended'&&view.players[0].id===nickname);
    el('my-role').textContent='你的角色：'+(view.role[1]==='0'?'獨立陣營':view.role[0]==='B'?'藍隊':'紅隊')+'・'+roleNames[Number(view.role[1])]+(view.trueCurse?'｜真詛咒：'+view.trueCurse:'');
    el('game-status').textContent=view.status==='ended'?view.event:'持刀者：'+view.holder+'｜'+view.event;
    renderPlayers(view.players);
    view.players.forEach((p,i)=>{
        const card=el('player'+i), known=p.role||(p.id===nickname?view.role:(Object.hasOwn(view.known,p.id)?view.known[p.id]:null));
        card.querySelector('.card').src='./img/'+(known|| (view.clue.id===p.id?'card-'+view.clue.team:'card-back'))+'.png';
        card.querySelector('.knife').src='./img/'+(view.holder===p.id?'knife':'knife-back')+'.png';
        p.tokens.forEach((token,slot)=>{
            const mark=card.querySelector('.selection'+(slot+1));
            mark.style.backgroundImage=token?'url("./img/'+(slot===0?'skill-':'expose-')+token+'.png")':'none';
            mark.title=token?(slot===0?'等級 '+token:tokenNames[token]+'陣營'):'未揭露';
        });
        const items=[p.quill?'leader':null,p.shields[0]?p.shields[0]+'-guard':null,p.sword?p.sword+'-sword':null,p.staff?'magic':null,p.fan?'fan':null,p.cursed?'curse':null];
        const descriptions=['族長改由最大數字角色擔任',p.shields.length?'盾牌保護：'+p.shields.join('、'):'','守護中','法杖：陣營指示物改為未知','折扇：不能接受干涉','詛咒：結束時揭曉'];
        items.forEach((item,j)=>{const mark=card.querySelector('.item'+(j+1));mark.style.backgroundImage=item?'url("./img/'+item+'.png")':'none';mark.title=item?descriptions[j]:'';});
    });
    renderActions();
    if(previous?.gameId!==view.gameId || (view.actions.length && !previous?.actions.length))el('game-controls').scrollIntoView({block:'start'});
    const key=view.gameId+':'+view.revision;
    if(key!==lastEvent){appendChat(view.event);lastEvent=key;}
}
function renderPlayers(players){
    document.querySelectorAll('.player').forEach((card,i)=>{
        card.hidden=!players[i];
        if(players[i])card.querySelector('.nickname').textContent=players[i].id;
    });
    const list=el('onlineList').contentDocument?.body;
    if(list){list.replaceChildren();players.forEach(p=>{const d=document.createElement('div');d.textContent=p.id;list.appendChild(d);});styleFrame(list);}
}
function styleFrame(body){body.style.cssText='background:#12121f;color:#e8d5b7;font:16px sans-serif;line-height:1.7;overflow-wrap:anywhere;padding:8px';}
function appendChat(text){const body=el('chatbox').contentDocument?.body;if(!body)return;styleFrame(body);const row=document.createElement('div');row.textContent=text;body.appendChild(row);el('chatbox').contentWindow.scrollTo(0,body.scrollHeight);}
function lobby(msg){
    gameView=null;selection=null;pending=false;lastEvent='';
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
