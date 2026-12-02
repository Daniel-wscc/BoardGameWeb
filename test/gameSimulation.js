'use strict';
// Uses the production server and its legal-action views, not a parallel rule engine.
const assert=require('node:assert/strict');
const {once}=require('node:events');
const WebSocket=require('ws');
const {createGameServer}=require('../Server');
function choose(view){
    const choices=view.actions;
    const find=type=>choices.find(a=>a.action===type);
    if(find('attack')?.targets.length)return {action:'attack',target:find('attack').targets[0]};
    if(find('bear'))return {action:'bear'};
    if(find('reveal'))return {action:'reveal',...find('reveal').options[0]};
    if(find('decline'))return {action:'decline'};
    if(find('heal'))return {action:'heal',slot:find('heal').slots[0]};
    if(find('pass'))return {action:'pass',target:find('pass').targets[0]};
    throw Error('No legal progress');
}
async function run(count){
    const {server,wss}=createGameServer();server.listen(0,'127.0.0.1');await once(server,'listening');
    const clients=[];
    try{
        for(let i=0;i<count;i++){
            const ws=new WebSocket('ws://127.0.0.1:'+server.address().port);await once(ws,'open');
            ws.queue=[];ws.on('message',raw=>{const msg=JSON.parse(raw);ws.queue.push(msg);if(msg.type==='knifeState')ws.view=msg;});
            clients.push(ws);const welcome=once(ws,'message');ws.send(JSON.stringify({type:'login',id:'P'+i,gameType:'knife'}));await welcome;
        }
        clients[0].send(JSON.stringify({type:'startGame'}));
        async function waitFor(predicate){const until=Date.now()+5000;while(!predicate()){if(Date.now()>until)throw Error('State timeout');await new Promise(r=>setTimeout(r,2));}}
        await waitFor(()=>clients.every(c=>c.view));
        let steps=0;
        while(clients[0].view.status!=='ended'&&steps++<200){
            const view=clients[0].view,actor=Number(view.phase.actor.slice(1)),current=clients[actor].view;
            assert.equal(current.revision,view.revision);
            clients[actor].send(JSON.stringify({type:'knifeAction',gameId:current.gameId,revision:current.revision,...choose(current)}));
            await waitFor(()=>clients.every(c=>c.view.revision===current.revision+1));
            assert.ok(clients.every(c=>!c.queue.some(m=>m.type==='actionError')));
            if(clients[0].view.status==='playing')assert.ok(clients.every(c=>c.view.players.every(p=>!p.role)));
        }
        assert.equal(clients[0].view.status,'ended');
        const outcome=clients[0].view.result;
        assert.ok(clients.every(c=>JSON.stringify(c.view.result)===JSON.stringify(outcome)));
        assert.ok(clients.every(c=>c.view.actions.length===0));
        console.log(`${count} players: ${steps} acknowledged actions; same final result ${outcome.winner}; no hidden-role broadcasts`);
    }finally{clients.forEach(c=>c.terminate());wss.clients.forEach(c=>c.terminate());await new Promise(r=>wss.close(r));await new Promise(r=>server.close(r));}
}
(async()=>{for(const count of [6,7,8,9,10,11,12])await run(count);})().catch(e=>{console.error(e);process.exitCode=1;});
