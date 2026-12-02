import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const WebSocket=require('ws');
const {createGameServer}=require('../Server');

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(predicate,ms=5000){const end=Date.now()+ms;while(!predicate()){if(Date.now()>end)throw Error('timeout waiting for condition');await sleep(5);}}
async function boot(options){
    const app=createGameServer({clockTickMs:15,...options});app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
    app.url='ws://127.0.0.1:'+app.server.address().port;app.sockets=[];
    app.connect=async()=>{const ws=new WebSocket(app.url);ws.inbox=[];ws.on('message',raw=>{const m=JSON.parse(raw);ws.inbox.push(m);if(m.type==='knifeState')ws.view=m;if(m.type==='session')ws.session=m;});await once(ws,'open');app.sockets.push(ws);return ws;};
    app.stop=async()=>{app.sockets.forEach(s=>s.terminate());app.wss.clients.forEach(c=>c.terminate());await new Promise(r=>app.wss.close(r));await new Promise(r=>app.server.close(r));};
    return app;
}
const has=(ws,type)=>ws.inbox.some(m=>m.type===type);
async function lobby(app,n=6){const players=[];for(let i=0;i<n;i++){const ws=await app.connect();ws.send(JSON.stringify({type:'login',id:'P'+i,gameType:'knife'}));await until(()=>ws.session);players.push(ws);}return players;}
async function started(app,timer,n=6){
    const players=await lobby(app,n);
    app.games.get('knife').timer=timer;
    players[0].send(JSON.stringify({type:'startGame'}));
    await until(()=>players.every(p=>p.view));
    return players;
}
const setTimer=(ws,body)=>ws.send(JSON.stringify({type:'setTimer',...body}));

describe('Blood Bound turn timer',function(){
    this.timeout(15000);
    let app;
    afterEach(async()=>{if(app)await app.stop();app=null;});

    it('plays the default action when time runs out and tells everyone',async()=>{
        app=await boot({});const players=await started(app,{enabled:true,main:0.2,short:0.2});
        assert.equal(players[0].view.timer.clock.actor,players[0].view.phase.actor);
        await until(()=>players[2].view.revision>=1);
        assert.match(players[2].view.event,/逾時自動/);
        assert.ok(players.every(p=>p.view.timer.enabled));
    });

    it('does nothing while the clock is switched off',async()=>{
        app=await boot({});const players=await started(app,{enabled:false,main:0.1,short:0.1});
        await sleep(400);
        assert.equal(players[0].view.revision,0);assert.equal(players[0].view.timer.clock,null);
    });

    it('only the host may change the settings, and bad values are refused',async()=>{
        app=await boot({});const players=await started(app,{enabled:false,main:60,short:30});
        setTimer(players[2],{enabled:true,main:20,short:15});
        await until(()=>has(players[2],'actionError'));
        assert.equal(app.games.get('knife').timer.enabled,false);
        for(const bad of [{enabled:true,main:1,short:15},{enabled:'on',main:20,short:15},{enabled:true,main:20}]){
            const before=players[0].inbox.filter(m=>m.type==='actionError').length;
            setTimer(players[0],bad);await until(()=>players[0].inbox.filter(m=>m.type==='actionError').length>before);
        }
        setTimer(players[0],{enabled:true,main:20,short:15});
        await until(()=>players.every(p=>p.inbox.some(m=>m.type==='timerSettings'&&m.timer.enabled&&m.timer.main===20)));
        await until(()=>players.every(p=>p.view.timer.clock?.limitMs===20000));
        assert.deepEqual(app.games.get('knife').timer,{enabled:true,main:20,short:15});
    });

    it('spectators see the clock but cannot change it',async()=>{
        app=await boot({});const players=await started(app,{enabled:true,main:60,short:30});
        const watcher=await app.connect();watcher.send(JSON.stringify({type:'login',id:'Fan',gameType:'knife'}));await until(()=>watcher.view);
        assert.equal(watcher.view.spectator,true);assert.equal(watcher.view.timer.clock.limitMs,60000);
        setTimer(watcher,{enabled:false,main:60,short:30});await sleep(100);
        assert.equal(app.games.get('knife').timer.enabled,true);
    });

    it('a disconnected actor keeps the clock paused until they return',async()=>{
        app=await boot({graceMs:5000});const players=await started(app,{enabled:true,main:0.4,short:0.4});
        const actorId=players[0].view.phase.actor,idx=Number(actorId.slice(1)),token=players[idx].session.token;
        players[idx].terminate();
        await until(()=>players[(idx+1)%6].view.away?.[actorId]>=0);
        await sleep(900);
        assert.equal(app.games.get('knife').knife.revision,0,'no timeout while the actor is away');
        const back=await app.connect();back.send(JSON.stringify({type:'resume',id:actorId,token}));
        await until(()=>back.view);
        assert.equal(back.view.timer.clock.paused,false);
        await until(()=>app.games.get('knife').knife.revision>=1);
    });

    it('marks players idle after three consecutive timeouts and clears it on manual play',async()=>{
        app=await boot({});const players=await started(app,{enabled:true,main:0.05,short:0.05});
        await until(()=>players[0].view.timer.idle.length>0,12000);
        assert.ok(players[0].view.timer.idle.length>=1);
        const idleId=players[0].view.timer.idle[0],ws=players[Number(idleId.slice(1))];
        app.games.get('knife').timer={enabled:false,main:60,short:30};
        await sleep(100);
        const state=app.games.get('knife').knife;
        const actor=state.phase.actor;
        app.games.get('knife').idle[actor]=3;
        const mover=players[Number(actor.slice(1))];
        const v=mover.view;
        mover.send(JSON.stringify({type:'knifeAction',gameId:v.gameId,revision:v.revision,action:'pass',target:v.actions.find(a=>a.action==='pass').targets[0]}));
        await until(()=>app.games.get('knife').idle[actor]===0);
    });

    it('closes an intervention window by treating silent players as 不干涉',async()=>{
        app=await boot({});const players=await started(app,{enabled:false,main:60,short:60});
        const data=app.games.get('knife'),actor=data.knife.phase.actor;
        const holder=players[Number(actor.slice(1))],view=holder.view;
        const victim=view.actions.find(a=>a.action==='attack').targets[0];
        holder.send(JSON.stringify({type:'knifeAction',gameId:view.gameId,revision:view.revision,action:'attack',target:victim}));
        const defender=players[Number(victim.slice(1))];
        await until(()=>defender.view.phase.type==='defend');
        data.timer={enabled:true,main:60,short:0.2};
        defender.send(JSON.stringify({type:'knifeAction',gameId:defender.view.gameId,revision:defender.view.revision,action:'help'}));
        await until(()=>defender.view.intervention?.length===4);
        assert.ok(defender.view.intervention.every(x=>x.status==='pending'));
        await until(()=>defender.view.phase.type==='reveal',3000);
        assert.equal(defender.view.phase.actor,victim);
        assert.match(defender.view.event,/不干涉|自行承受/);
    });
});
