'use strict';
// Seat identity for reconnects. The token is random (192 bit), handed only to the socket that
// logged in, and only its SHA-256 digest is kept; a player name alone never grants a seat.
const crypto = require('node:crypto');
const digest = text => crypto.createHash('sha256').update(text).digest();
const bucket = (data,key) => data[key] ??= Object.create(null);
function issue(data,id) {
    const token = crypto.randomBytes(24).toString('base64url');
    bucket(data,'tokens')[id] = digest(token);
    return token;
}
function verify(data,id,token) {
    if(typeof id!=='string' || typeof token!=='string' || token.length>100 || !data?.tokens) return false;
    const known = data.tokens[id];
    return Boolean(known) && crypto.timingSafeEqual(known,digest(token));
}
function revoke(data,id) { if(data.tokens) delete data.tokens[id]; }
function keepTokens(from,to,users) {
    to.tokens = Object.create(null);
    for(const id of users) if(from.tokens?.[id]) to.tokens[id] = from.tokens[id];
}
// Milliseconds each disconnected player still has to come back.
function awayList(data,now = Date.now()) {
    const list = {};
    for(const [id,until] of Object.entries(data.away||{})) list[id] = Math.max(0,until-now);
    return list;
}
module.exports = { issue, verify, revoke, keepTokens, awayList, bucket };
