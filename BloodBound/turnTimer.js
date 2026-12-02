'use strict';
// Server-side turn clock. Lives in the room data (no timers of its own); Server.js ticks it.
// Defaults on timeout: turn=pass to next seat, defend=bear (the intervention window closes), reveal=last
// unrevealed slot (inquisitor's free token => unknown), ability=decline, heal=first wounded slot.
const engine = require('./engine');
const DEFAULTS = { enabled:true, main:60, short:30 };
const LIMITS = { main:[10,600], short:[10,300] };
const IDLE_AFTER = 3;
const settings = data => data.timer ??= { ...DEFAULTS };
const pendingInterveners = s => (engine.interventionView(s)||[]).filter(x=>x.status==='pending').map(x=>x.id);
function validate(input) {
    if(!input || typeof input.enabled!=='boolean') return null;
    const out = { enabled:input.enabled };
    for(const key of ['main','short']) {
        const n = input[key];
        if(!Number.isInteger(n) || n<LIMITS[key][0] || n>LIMITS[key][1]) return null;
        out[key] = n;
    }
    return out;
}
// What the player on the clock is being waited for, and how long they get.
function phaseInfo(data) {
    const s = data.knife;
    if(!s || s.status!=='playing' || !s.phase.actor) return null;
    const { type, actor, help } = s.phase, t = settings(data);
    if(type==='defend') {
        // Intervention window: open while someone has not answered, then the defender gets a fresh window to pick.
        const open = help && pendingInterveners(s).length>0;
        return { actor, key:'defend|'+actor+'|'+(help?'help':'ask')+'|'+s.phase.attacker+'|'+(open?'open':'closed'), seconds:help?t.short:t.main };
    }
    if(type==='reveal' || type==='heal') return { actor, key:type+'|'+actor, seconds:t.short };
    if(type==='turn' || type==='ability') return { actor, key:type+'|'+actor, seconds:t.main };
    return null;
}
// Called whenever the public state is (re)published: starts a fresh clock for a new phase.
function sync(data, now = Date.now()) {
    const info = settings(data).enabled && phaseInfo(data);
    if(!info) { data.clock = null; return; }
    const sig = data.knife.gameId+':'+data.knife.revision, clock = data.clock;
    // Extra intervention offers do not restart the window; every other new revision is a new phase.
    if(clock && clock.sig===sig) return;
    if(clock && clock.gameId===data.knife.gameId && clock.key===info.key && info.key.startsWith('defend|')) { clock.sig = sig; return; }
    data.clock = { gameId:data.knife.gameId, sig, key:info.key, actor:info.actor, limitMs:info.seconds*1000, deadline:now+info.seconds*1000, last:now };
}
function view(data, now = Date.now()) {
    const t = settings(data), clock = data.clock;
    const idle = Object.entries(data.idle||{}).filter(([,n])=>n>=IDLE_AFTER).map(([id])=>id);
    return { enabled:t.enabled, main:t.main, short:t.short, idle,
        clock: clock ? { actor:clock.actor, limitMs:clock.limitMs, remainingMs:Math.max(0,clock.deadline-now), paused:Boolean(data.away?.[clock.actor]) } : null };
}
function chooseReveal(options) {
    const last = Math.max(...options.map(o=>o.slot)), same = options.filter(o=>o.slot===last);
    // A slot with several choices is the inquisitor's free token: show the question mark, never a clan colour.
    return same.length>1 ? same.find(o=>o.token==='N') || same[0] : same[0];
}
function defaultAction(s, id) {
    const actions = engine.legal(s,id), find = type => actions.find(a=>a.action===type);
    switch(s.phase.type) {
        case 'turn': {
            const next = s.players[(s.players.findIndex(p=>p.id===id)+1)%s.players.length].id;
            return find('pass')?.targets.includes(next) ? { action:'pass', target:next } : null;
        }
        case 'defend': return find('bear') ? { action:'bear' } : null;
        case 'reveal': return find('reveal')?.options.length ? { action:'reveal', ...chooseReveal(find('reveal').options) } : null;
        case 'ability': return find('decline') ? { action:'decline' } : null;
        case 'heal': return find('heal')?.slots.length ? { action:'heal', slot:find('heal').slots[0] } : null;
        default: return null;
    }
}
// Returns true when it played a timeout action (caller must publish). Never acts on a stale clock.
function tick(data, now = Date.now()) {
    const clock = data.clock;
    if(!clock || !data.knife || data.knife.status!=='playing') return false;
    if(clock.sig !== data.knife.gameId+':'+data.knife.revision) { sync(data,now); return false; }
    // A player in their disconnect grace period does not lose the clock; it resumes when they return.
    if(data.away?.[clock.actor]) { clock.deadline += now-clock.last; clock.last = now; return false; }
    clock.last = now;
    if(now < clock.deadline) return false;
    const s = data.knife, id = clock.actor;
    // Intervention window ran out: everyone who has not answered counts as 不干涉 (not anyone's idleness).
    const silent = s.phase.type==='defend' && s.phase.help ? pendingInterveners(s) : [];
    if(silent.length) {
        try { for(const who of silent) if(s.status==='playing' && s.phase.type==='defend') engine.act(s,who,{ gameId:s.gameId, revision:s.revision, action:'skip' }); }
        catch { data.clock = null; return false; }
        s.event += '（逾時，視為不干涉）';
        return true;
    }
    const step = defaultAction(s,id);
    if(!step || s.phase.actor!==id) { data.clock = null; return false; }
    try { engine.act(s,id,{ gameId:s.gameId, revision:s.revision, ...step }); }
    catch { data.clock = null; return false; }
    s.event += '（逾時自動）';
    (data.idle ??= {})[id] = (data.idle[id]||0)+1;
    return true;
}
const noteManualAction = (data,id) => { if(data.idle?.[id]) data.idle[id] = 0; };
module.exports = { DEFAULTS, IDLE_AFTER, settings, validate, sync, view, tick, defaultAction, chooseReveal, noteManualAction };
