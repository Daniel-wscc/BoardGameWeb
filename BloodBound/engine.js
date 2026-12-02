'use strict';
// FFG Blood Bound V3: server-owned state; only viewFor() may cross the wire.
const { randomUUID } = require('node:crypto');
const TOKENS = ['NFF','1TT','2NN','3NN','4NN','5TT','6TT','7TN','8TN','9TN'];
const rank = p => Number(p.role.slice(1));
const clan = p => rank(p) === 0 ? 'N' : p.role[0];
const wounds = p => p.tokens.filter(Boolean).length;
function shuffle(a, random = Math.random) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
}
function deal(count, random = Math.random) {
    const pool = team => shuffle(Array.from({length:9},(_,i)=>team+(i+1)),random).slice(0,Math.floor(count/2));
    const cards = [...pool('B'),...pool('R')];
    if (count % 2) cards.push(random() < .5 ? 'B0' : 'R0');
    return shuffle(cards,random);
}
function create(names, roles = deal(names.length), first = names[Math.floor(Math.random()*names.length)]) {
    if (names.length < 6 || names.length > 12 || new Set(names).size !== names.length) throw Error('需要 6–12 位不同玩家');
    if (roles.length !== names.length || !names.includes(first) || new Set(roles).size !== roles.length || roles.some(r=>! /^[BR][0-9]$/.test(r))) throw Error('角色配置錯誤');
    return { gameId:randomUUID(), revision:0, status:'playing', holder:first, phase:{type:'turn',actor:first},
        players:names.map((id,i)=>({id,role:roles[i],tokens:[null,null,null],staffs:0,fans:0,quill:false,known:Object.create(null)})),
        guards:[], curses:null, result:null, event:'遊戲開始' };
}
const player = (s,id) => s.players.find(p=>p.id===id);
const protectedPlayer = (s,id) => s.guards.some(g=>g.targets.includes(id));
// Who may be asked to intervene in the current attack: rank still in the supply, not the target, not the attacker.
const interveners = (s,ctx=s.phase) => s.players.filter(p=>!p.tokens[0] && p.id!==ctx.actor && p.id!==ctx.attacker).map(p=>p.id);
const responded = (ctx,id) => ctx.offers.includes(id) || (ctx.declined||[]).includes(id);
// Public answer of each possible intervener while the defender is waiting: pending / declined / offered.
function interventionView(s) {
    const ctx=s.phase;
    if(s.status!=='playing' || ctx.type!=='defend' || !ctx.help) return null;
    return interveners(s).map(id=>({id,status:ctx.offers.includes(id)?'offered':(ctx.declined||[]).includes(id)?'declined':'pending'}));
}
const leader = (s,team) => {
    const members=s.players.filter(p=>clan(p)===team).sort((a,b)=>rank(a)-rank(b));
    return members.some(p=>p.quill) ? members.at(-1) : members[0];
};
function finish(s,holder) { s.holder=holder; s.phase={type:'turn',actor:holder}; }
function capture(s,victim,source) {
    const attacker=player(s,source), target=player(s,victim);
    let winner;
    if (clan(target)==='N') winner='N';
    else {
        const enemy=clan(attacker)==='B'?'R':'B';
        winner=leader(s,enemy).id===victim ? clan(attacker) : enemy;
        if (s.curses && s.curses.trueTarget===leader(s,winner).id) winner='N';
    }
    s.status='ended'; s.phase={type:'ended',actor:null};
    s.result={winner,captured:victim,source,winners:s.players.filter(p=>clan(p)===winner).map(p=>p.id)};
    s.event=(winner==='N'?'調查官':winner==='B'?'藍隊':'紅隊')+'獲勝';
}
function abilityTargets(s,p,ctx) {
    const ids=s.players.map(p=>p.id), other=ids.filter(id=>id!==p.id), vulnerable=ids.filter(id=>!protectedPlayer(s,id));
    switch(rank(p)) {
        case 0: return s.curses ? [] : other;
        case 1: return [p.id];
        case 2: case 5: return vulnerable;
        case 3: return other;
        case 4: return ctx.intervened ? [ctx.originalTarget] : [];
        case 6: { const g=s.guards.find(g=>g.owner===p.id); return wounds(p)<3 ? other.filter(id=>!g?.targets.includes(id)) : []; }
        case 7: return vulnerable.includes(ctx.attacker)?[ctx.attacker]:[];
        case 8: return s.players.reduce((n,p)=>n+p.staffs,0)+(p.staffs?1:2)<=6 ? other : [];
        case 9: return s.players.reduce((n,p)=>n+p.fans,0)<4 ? other : [];
        default: return [];
    }
}
function revealOptions(p,forceRank=false) {
    if (forceRank && !p.tokens[0]) return [{slot:0,token:String(rank(p)||'N')}];
    return TOKENS[rank(p)].split('').flatMap((token,slot)=> {
        if (p.tokens[slot]) return [];
        if (slot===0) return [{slot,token}];
        if (p.staffs) return [{slot,token:'N'}];
        if (token==='F') return ['B','R','N'].map(token=>({slot,token}));
        return [{slot,token:token==='T'?p.role[0]:token}];
    });
}
function applyReveal(s,slot,token) {
    const ctx=s.phase, p=player(s,ctx.actor);
    p.tokens[slot]=token;
    s.event=p.id+' 揭露了'+(slot===0?'等級':'陣營')+'指示物';
    if(wounds(p)===3) s.guards=s.guards.filter(g=>g.owner!==p.id);
    if(ctx.remaining>1) {
        beginWound(s,{...ctx,remaining:ctx.remaining-1});
    } else if(ctx.normal && slot===0 && abilityTargets(s,p,ctx).length) {
        s.phase={...ctx,type:'ability',actor:p.id};
    } else finish(s,ctx.next);
}
function beginWound(s,ctx) {
    if(wounds(player(s,ctx.actor))===3) {capture(s,ctx.actor,ctx.source);return;}
    s.phase={...ctx,type:'reveal'};
    if(ctx.forceRank && !player(s,ctx.actor).tokens[0]) applyReveal(s,0,String(rank(player(s,ctx.actor))||'N'));
}
function normalWound(s,actor,intervened) {
    const attack=s.phase;
    beginWound(s,{actor,source:attack.attacker,attacker:attack.attacker,originalTarget:attack.actor,
        normal:true,intervened,remaining:1,next:actor,forceRank:intervened});
}
function legal(s,id) {
    const p=player(s,id), ctx=s.phase;
    if(!p || s.status!=='playing')return [];
    const action=(type,extra={})=>({action:type,...extra});
    if(ctx.type==='defend' && ctx.help && !p.tokens[0] && id!==ctx.actor && id!==ctx.attacker && !responded(ctx,id)) return [action('intervene'),action('skip')];
    if(ctx.actor!==id)return [];
    switch(ctx.type) {
        case 'turn': return [action('pass',{targets:s.players.filter(q=>q.id!==id).map(q=>q.id)}),
            action('attack',{targets:s.players.filter(q=>q.id!==id&&!protectedPlayer(s,q.id)&&!(rank(p)===0&&wounds(q)===3)).map(q=>q.id)})];
        case 'defend': return [action('bear'),...(!ctx.help&&!p.fans&&interveners(s).length?[action('help')]:[]),...(ctx.offers.length?[action('accept',{targets:ctx.offers.slice()})]:[])];
        case 'reveal': return [action('reveal',{options:revealOptions(p,ctx.forceRank)})];
        case 'ability': {
            const targets=abilityTargets(s,p,ctx);
            return [action('decline'),...(targets.length?[action('ability',{rank:rank(p),targets,
                count:rank(p)===3?2:rank(p)===0?(s.players.length-3)/2:1,
                modes:rank(p)===4 ? ['Heal',...(!protectedPlayer(s,ctx.originalTarget)?['Damage']:[])] : []})]:[])];
        }
        case 'heal': return [action('heal',{slots:p.tokens.flatMap((v,i)=>v?[i]:[])})];
        default:return [];
    }
}
function useAbility(s,id,msg) {
    const p=player(s,id), ctx=s.phase, n=rank(p), targets=abilityTargets(s,p,ctx);
    if(!targets.length)throw Error('目前無法使用此能力');
    const chosen=msg.targets || [msg.target];
    if(!Array.isArray(chosen)||chosen.some(t=>!targets.includes(t)))throw Error('能力目標無效');
    const count=n===3?2:n===0?(s.players.length-3)/2:1;
    if(chosen.length!==count || new Set(chosen).size!==count)throw Error('請選擇正確數量的不同玩家');
    if(n===4 && !legal(s,id).find(a=>a.action==='ability').modes.includes(msg.mode))throw Error('能力選項無效');
    const target=chosen[0];
    s.event=id+' 使用角色能力';
    switch(n) {
        case 0: s.curses={owner:id,trueTarget:target,targets:chosen.slice()};break;
        case 1: p.quill=true;break;
        case 2: case 5:
            beginWound(s,{actor:target,source:id,normal:false,remaining:n===2?2:1,next:target,forceRank:n===5});return;
        case 3: chosen.forEach(t=>p.known[t]=player(s,t).role);break;
        case 4:
            if(msg.mode==='Damage') {beginWound(s,{actor:target,source:id,normal:false,remaining:1,next:id});return;}
            if(wounds(player(s,target))) {s.phase={type:'heal',actor:target,next:id};return;}
            break;
        case 6: {
            let guard=s.guards.find(g=>g.owner===id);
            if(!guard) {guard={owner:id,color:s.guards.some(g=>g.color==='purple')?'blue':'purple',targets:[]};s.guards.push(guard);}
            guard.targets.push(target);break;
        }
        case 7: beginWound(s,{actor:target,source:id,normal:false,remaining:1,next:id});return;
        case 8: player(s,target).staffs++;if(!p.staffs)p.staffs=1;break;
        case 9: player(s,target).fans++;break;
    }
    finish(s,ctx.next);
}
function act(s,id,msg) {
    if(!msg || msg.gameId!==s.gameId || msg.revision!==s.revision)throw Error('狀態已更新，請依最新畫面操作');
    const permission=legal(s,id).find(a=>a.action===msg.action);
    if(!permission)throw Error('目前不是你的操作階段');
    if(permission.targets&&!permission.targets.includes(msg.target) && msg.action!=='ability')throw Error('目標無效');
    const ctx=s.phase;
    switch(msg.action) {
        case 'pass': finish(s,msg.target);s.event=id+' 將匕首交給 '+msg.target;break;
        case 'attack':
            s.event=id+' 攻擊 '+msg.target;
            s.phase={type:'defend',actor:msg.target,attacker:id,help:false,offers:[],declined:[]};
            if(player(s,msg.target).fans)normalWound(s,msg.target,false);
            break;
        case 'help': ctx.help=true;s.event=id+' 請求干涉';break;
        case 'intervene':ctx.offers.push(id);s.event=id+' 提出干涉';break;
        case 'skip':
            (ctx.declined??=[]).push(id);s.event=id+' 不干涉';
            // Everyone answered and nobody offered: nothing left to wait for, the target bears the wound.
            if(!ctx.offers.length && interveners(s,ctx).every(q=>responded(ctx,q))){s.event+='；無人干涉，'+ctx.actor+' 自行承受';normalWound(s,ctx.actor,false);}
            break;
        case 'accept':normalWound(s,msg.target,true);break;
        case 'bear':normalWound(s,id,false);break;
        case 'reveal':
            if(!permission.options.some(o=>o.slot===msg.slot&&o.token===msg.token))throw Error('指示物無效');
            applyReveal(s,msg.slot,msg.token);break;
        case 'decline':finish(s,ctx.next);s.event=id+' 不使用能力';break;
        case 'ability':useAbility(s,id,msg);break;
        case 'heal':
            if(!permission.slots.includes(msg.slot))throw Error('只能治療已受的傷');
            player(s,id).tokens[msg.slot]=null;finish(s,ctx.next);s.event=id+' 治療一點傷害';break;
        default:throw Error('未知操作');
    }
    s.revision++;
}
// Everything every seat may see; shared by player and spectator views so neither can drift into leaking.
function publicPlayers(s) {
    return s.players.map(p=>({id:p.id,tokens:p.tokens.slice(),staff:!!p.staffs,fan:!!p.fans,quill:p.quill,
        shields:s.guards.filter(g=>g.targets.includes(p.id)).map(g=>g.color),sword:s.guards.find(g=>g.owner===p.id)?.color,
        cursed:!!s.curses?.targets.includes(p.id),...(s.status==='ended'?{role:p.role}:{})}));
}
function viewFor(s,id) {
    const self=player(s,id), index=s.players.indexOf(self), neighbor=s.players[(index+1)%s.players.length];
    if(!self)throw Error('玩家不在此局');
    const clue=rank(neighbor)===3 ? (neighbor.role[0]==='B'?'R':'B') : neighbor.role[0];
    return {type:'knifeState',gameId:s.gameId,revision:s.revision,status:s.status,holder:s.holder,phase:{type:s.phase.type,actor:s.phase.actor},
        event:s.event,result:s.result,actions:legal(s,id),role:self.role,clue:{id:neighbor.id,team:clue},known:{...self.known},
        trueCurse:s.curses?.owner===id || s.status==='ended' ? s.curses?.trueTarget : undefined,
        intervention:interventionView(s),players:publicPlayers(s)};
}
// Spectators see exactly the public table: no role, clue, Harlequin knowledge or actions; roles and the true curse only once the match has ended.
function spectate(s) {
    return {type:'knifeState',spectator:true,gameId:s.gameId,revision:s.revision,status:s.status,holder:s.holder,phase:{type:s.phase.type,actor:s.phase.actor},
        event:s.event,result:s.result,actions:[],role:null,clue:null,known:{},
        trueCurse:s.status==='ended' ? s.curses?.trueTarget : undefined,
        intervention:interventionView(s),players:publicPlayers(s)};
}
module.exports={create,deal,act,viewFor,spectate,interveners,interventionView,legal,leader,wounds,protectedPlayer};
