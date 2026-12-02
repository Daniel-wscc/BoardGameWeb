import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const WebSocket=require('ws');
const {createGameServer}=require('../Server');
const transport=require('../BloodBound/transport');

const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(predicate,ms=3000){const end=Date.now()+ms;while(!predicate()){if(Date.now()>end)throw Error('timeout waiting for condition');await sleep(5);}}
async function boot(options){
    const app=createGameServer(options);app.server.listen(0,'127.0.0.1');await once(app.server,'listening');
    app.url='ws://127.0.0.1:'+app.server.address().port;app.sockets=[];
    app.connect=async()=>{const ws=new WebSocket(app.url);ws.inbox=[];ws.on('message',raw=>{const m=JSON.parse(raw);ws.inbox.push(m);if(m.type==='knifeState')ws.view=m;if(m.type==='session')ws.session=m;});await once(ws,'open');app.sockets.push(ws);return ws;};
    app.stop=async()=>{app.sockets.forEach(s=>s.terminate());app.wss.clients.forEach(c=>c.terminate());await new Promise(r=>app.wss.close(r));await new Promise(r=>app.server.close(r));};
    return app;
}
const has=(ws,type)=>ws.inbox.some(m=>m.type===type);
async function lobby(app,n=6){
    const players=[];
    for(let i=0;i<n;i++){const ws=await app.connect();ws.send(JSON.stringify({type:'login',id:'P'+i,gameType:'knife'}));await until(()=>ws.session);players.push(ws);}
    return players;
}
async function started(app,n=6){
    const players=await lobby(app,n);
    players[0].send(JSON.stringify({type:'startGame'}));
    await until(()=>players.every(p=>p.view));
    return players;
}

describe('Blood Bound reconnect, heartbeat and result-screen protection',function(){
    this.timeout(10000);
    let app;
    afterEach(async()=>{if(app)await app.stop();app=null;});

    it('login hands the seat token only to its owner',async()=>{
        app=await boot({});const players=await lobby(app);
        const tokens=players.map(p=>p.session.token);
        assert.equal(new Set(tokens).size,6);
        for(const p of players)for(const m of p.inbox)if(m.type!=='session')assert.ok(!JSON.stringify(m).includes(p.session.token));
        assert.ok(players.every(p=>players.every(q=>q===p||!JSON.stringify(p.inbox).includes(q.session.token))));
    });

    it('a dropped player keeps the match alive and returns to the same seat with the token',async()=>{
        app=await boot({graceMs:5000});const players=await started(app);
        const victim=players[3],before=victim.view,{token}=victim.session;
        victim.terminate();
        await until(()=>players[0].view.away?.P3>0);
        assert.equal(players[0].view.status,'playing');
        assert.ok(players[0].view.away.P3<=5000);
        const back=await app.connect();back.send(JSON.stringify({type:'resume',id:'P3',token}));
        await until(()=>back.view);
        assert.equal(back.view.gameId,before.gameId);assert.equal(back.view.role,before.role);
        assert.equal(back.view.revision,before.revision);
        await until(()=>Object.keys(players[0].view.away).length===0);
        assert.ok(!has(players[0],'disconnect'));
    });

    it('wrong token, wrong name or no token cannot take a seat',async()=>{
        app=await boot({graceMs:5000});const players=await started(app);
        const stolen=players[2].session.token;
        players[3].terminate();await until(()=>players[0].view.away?.P3>0);
        for(const body of [{id:'P3',token:'x'.repeat(32)},{id:'P3'},{id:'P3',token:stolen},{id:'P3',token:12345},{id:{},token:stolen},{id:'__proto__',token:'a'}]){
            const attacker=await app.connect();attacker.send(JSON.stringify({type:'resume',...body}));
            await until(()=>has(attacker,'resumeFailed'));
            assert.ok(!attacker.view);
        }
        const bystander=await app.connect();bystander.send(JSON.stringify({type:'login',id:'P3',gameType:'knife'}));
        await until(()=>bystander.inbox.length>0);
        assert.ok(!bystander.session);
        assert.ok(players[0].view.away.P3>0,'seat is still reserved for the real owner');
    });

    it('a second connection with the valid token replaces the first without cancelling the match',async()=>{
        app=await boot({graceMs:5000});const players=await started(app);
        const old=players[1],{token}=old.session;
        const fresh=await app.connect();fresh.send(JSON.stringify({type:'resume',id:'P1',token}));
        await until(()=>fresh.view&&has(old,'replaced'));
        await until(()=>old.readyState===WebSocket.CLOSED);
        await sleep(50);
        assert.deepEqual(Object.keys(players[0].view.away),[]);
        assert.equal(players[0].view.status,'playing');
    });

    it('the match is cancelled only after the grace period runs out',async()=>{
        app=await boot({graceMs:200});const players=await started(app);
        players[4].terminate();
        await until(()=>players[0].view.away?.P4>=0);
        assert.ok(!has(players[0],'disconnect'));
        await until(()=>has(players[0],'disconnect'));
        const note=players[0].inbox.find(m=>m.type==='disconnect');
        assert.deepEqual(note.user,['P0','P1','P2','P3','P5']);
        const data=app.games.get('knife');
        assert.equal(data.gameState,0);assert.equal(data.knife,null);assert.deepEqual(Object.keys(data.away),[]);
        const late=await app.connect();late.send(JSON.stringify({type:'resume',id:'P4',token:players[4].session.token}));
        await until(()=>has(late,'resumeFailed'));
    });

    it('a lobby disconnect still resets the room immediately',async()=>{
        app=await boot({graceMs:5000});const players=await lobby(app);
        players[5].terminate();
        await until(()=>has(players[0],'disconnect'));
        assert.equal(app.games.get('knife').userList.length,5);
    });

    it('heartbeat pings and drops sockets that stop answering',async()=>{
        app=await boot({heartbeatMs:40});
        const quiet=await app.connect();quiet.pong=()=>{};
        const alive=await app.connect();
        let pings=0;alive.on('ping',()=>pings++);
        await until(()=>quiet.readyState===WebSocket.CLOSED);
        assert.ok(pings>=2);
        assert.equal(alive.readyState,WebSocket.OPEN);
    });

    it('oversized or broken frames close that socket instead of crashing the server',async()=>{
        app=await boot({});
        const bad=await app.connect();bad.send('x'.repeat(40000));
        await until(()=>bad.readyState===WebSocket.CLOSED);
        const next=await app.connect();next.send(JSON.stringify({type:'login',id:'Z',gameType:'knife'}));
        await until(()=>next.session);
    });

    it('a newcomer during the result screen waits without disturbing the finished match',async()=>{
        app=await boot({});const players=await started(app,7);
        // finish the match the way the public API would: force an ended engine state, then let the server publish it.
        const data=app.games.get('knife');
        data.knife.status='ended';data.knife.phase={type:'ended',actor:null};data.knife.result={winner:'B',captured:'P1',source:'P0',winners:['P0']};
        data.gameState=2;
        const room=data.userList.slice(),welcomes=players.map(p=>p.inbox.filter(m=>m.type==='welcome').length);
        const newcomer=await app.connect();newcomer.send(JSON.stringify({type:'login',id:'Late',gameType:'knife'}));
        await until(()=>newcomer.session&&has(players[0],'roster'));
        assert.equal(data.gameState,2);assert.ok(data.knife);
        assert.deepEqual(data.userList,[...room,'Late']);
        assert.deepEqual(players.map(p=>p.inbox.filter(m=>m.type==='welcome').length),welcomes);
        assert.ok(players.every(p=>!p.inbox.some(m=>m.type==='disconnect')));
        // the newcomer has no seat in the finished match and cannot crash anything by acting
        newcomer.send(JSON.stringify({type:'knifeAction',gameId:data.knife.gameId,revision:data.knife.revision,action:'pass',target:'P0'}));
        await until(()=>newcomer.inbox.some(m=>m.type==='actionError'));
        // host starts the next match: everyone, newcomer included, gets a fresh seat
        players[0].send(JSON.stringify({type:'startGame'}));
        assert.equal(newcomer.view.spectator,true);assert.equal(newcomer.view.status,'ended');
        await until(()=>newcomer.view.status==='playing'&&players.every(p=>p.view.status==='playing'));
        assert.equal(newcomer.view.players.length,8);
    });

    it('a leaver after the match ended is removed quietly and cannot block the next start',async()=>{
        app=await boot({graceMs:100});const players=await started(app,7);
        const data=app.games.get('knife');
        data.knife.status='ended';data.knife.phase={type:'ended',actor:null};data.knife.result={winner:'R',captured:'P1',source:'P0',winners:['P2']};
        data.gameState=2;
        players[6].terminate();
        await until(()=>players[0].inbox.some(m=>m.type==='roster'&&!m.user.includes('P6')));
        assert.equal(app.games.get('knife').gameState,2);
        assert.ok(players.slice(0,6).every(p=>p.view.status==='playing'||p.view.status==='ended'));
        assert.ok(players.slice(0,6).every(p=>!has(p,'disconnect')));
    });

    describe('spectators',function(){
        const join=async(name)=>{const w=await app.connect();w.send(JSON.stringify({type:'login',id:name,gameType:'knife'}));await until(()=>w.session&&w.view);return w;};
        const finish=(players)=>{const data=app.games.get('knife');data.knife.status='ended';data.knife.phase={type:'ended',actor:null};data.knife.result={winner:'B',captured:'P1',source:'P0',winners:['P0']};transport.publish(app.wss,data);return data;};

        it('a player joining mid-match watches the public table and gets no seat',async()=>{
            app=await boot({});const players=await started(app);
            const watcher=await join('Fan');
            assert.equal(watcher.session.spectator,true);
            assert.equal(watcher.view.spectator,true);assert.equal(watcher.view.players.length,6);
            const data=app.games.get('knife');
            assert.equal(data.userList.length,6);assert.deepEqual(data.spectators,['Fan']);
            await until(()=>players.every(p=>p.view.spectators?.includes('Fan')));
            assert.ok(players.every(p=>p.view.players.length===6&&p.view.players.every(q=>q.id!=='Fan')));
            assert.equal(data.gameState,1);assert.ok(!players.some(p=>has(p,'disconnect')));
        });

        it('spectator views leak nothing private and cannot act',async()=>{
            app=await boot({});const players=await started(app);
            const watcher=await join('Fan');
            const view=watcher.view,text=JSON.stringify(view);
            assert.equal(view.role,null);assert.equal(view.clue,null);assert.deepEqual(view.known,{});assert.deepEqual(view.actions,[]);assert.equal(view.trueCurse,undefined);
            assert.ok(view.players.every(p=>!('role' in p)));
            const data=app.games.get('knife');
            for(const p of data.knife.players)assert.ok(!text.includes('"'+p.role+'"'),'role string leaked');
            const rev=data.knife.revision,holder=data.knife.holder,before=JSON.stringify(data.knife);
            const actor=data.knife.phase.actor;
            for(const msg of [{type:'knifeAction',gameId:view.gameId,revision:view.revision,action:'pass',target:'P1'},{type:'knifeAction',gameId:view.gameId,revision:view.revision,action:'attack',target:'P1',id:actor},{type:'startGame'},{type:'message',text:'hi'},{type:'sound',text:'水啦'}])watcher.send(JSON.stringify(msg));
            await sleep(100);
            assert.equal(JSON.stringify(data.knife),before);assert.equal(data.knife.revision,rev);
            assert.ok(players.every(p=>!p.inbox.some(m=>m.type==='message')));
            assert.equal(data.knife.holder,holder);
        });

        it('a spectator leaving never triggers grace or cancel; players keep playing',async()=>{
            app=await boot({graceMs:100});const players=await started(app);
            const watcher=await join('Fan');
            await until(()=>players[0].view.spectators.includes('Fan'));
            watcher.terminate();
            await until(()=>players[0].view.spectators.length===0);
            await sleep(250);
            const data=app.games.get('knife');
            assert.deepEqual(Object.keys(data.away),[]);assert.equal(data.gameState,1);
            assert.ok(players.every(p=>!has(p,'disconnect')&&p.view.status==='playing'));
            assert.ok(!data.tokens.Fan);
        });

        it('a spectator can resume after a dropped connection and is replaced by newer ones',async()=>{
            app=await boot({});const players=await started(app);
            const watcher=await join('Fan'),{token}=watcher.session;
            const again=await app.connect();again.send(JSON.stringify({type:'resume',id:'Fan',token}));
            await until(()=>again.view?.spectator);
            await until(()=>has(watcher,'replaced'));
            assert.deepEqual(app.games.get('knife').spectators,['Fan']);
            const thief=await app.connect();thief.send(JSON.stringify({type:'resume',id:'Fan',token:'y'.repeat(32)}));
            await until(()=>has(thief,'resumeFailed'));
        });

        it('spectators are named uniquely and capped',async()=>{
            app=await boot({});await started(app);
            await join('Fan');
            const dup=await app.connect();dup.send(JSON.stringify({type:'login',id:'Fan',gameType:'knife'}));await until(()=>has(dup,'duplicateName'));
            const dup2=await app.connect();dup2.send(JSON.stringify({type:'login',id:'P2',gameType:'knife'}));await until(()=>has(dup2,'duplicateName'));
            for(let i=1;i<20;i++)await join('S'+i);
            const over=await app.connect();over.send(JSON.stringify({type:'login',id:'Over',gameType:'knife'}));await until(()=>has(over,'loginError'));
        });

        it('when the match ends spectators are announced and take seats in the next match',async()=>{
            app=await boot({});const players=await started(app);
            const a=await join('Fan'),b=await join('Fox');
            const data=finish(players);
            await until(()=>players[0].inbox.some(m=>m.type==='roster'&&m.user.includes('Fan')&&m.user.includes('Fox')));
            assert.deepEqual(data.spectators,[]);assert.deepEqual(data.userList.slice(6),['Fan','Fox']);
            const note=players[0].inbox.find(m=>m.type==='roster');assert.match(note.text,/Fan/);
            // still watching the result, now as roster members; the finished match is undisturbed
            await until(()=>a.view.status==='ended'&&b.view.status==='ended');
            assert.equal(a.view.spectator,true);
            players[0].send(JSON.stringify({type:'startGame'}));
            await until(()=>a.view.status==='playing'&&b.view.status==='playing'&&players.every(p=>p.view.status==='playing'));
            assert.equal(a.view.spectator,undefined);assert.equal(a.view.players.length,8);assert.equal(typeof a.view.role,'string');
        });

        it('a cancelled match seats spectators in the lobby instead of stranding them',async()=>{
            app=await boot({graceMs:150});const players=await started(app);
            const a=await join('Fan');
            players[4].terminate();
            await until(()=>has(a,'disconnect'));
            const data=app.games.get('knife');
            assert.equal(data.gameState,0);assert.deepEqual(data.spectators,[]);
            assert.deepEqual(data.userList,['P0','P1','P2','P3','P5','Fan']);
        });

        it('spectators beyond the 12-seat limit keep watching until a seat is free',async()=>{
            app=await boot({});const players=await started(app,12);
            const a=await join('Fan');
            finish(players);
            await sleep(80);
            const data=app.games.get('knife');
            assert.equal(data.userList.length,12);assert.deepEqual(data.spectators,['Fan']);
            players[11].terminate();
            await until(()=>data.userList.includes('Fan'));
            assert.deepEqual(data.spectators,[]);
        });
    });
});
