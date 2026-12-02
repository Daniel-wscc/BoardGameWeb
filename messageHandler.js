'use strict';
const knife = require('./BloodBound/transport');
const handlers = {
    login: require('./MessageType/LoginHandler'),
    message: require('./MessageType/BroadcastHandler'),
    sound: require('./MessageType/BroadcastHandler'),
    startGame: knife.start,
    knifeAction: knife.action,
    setTimer: knife.setTimer,
    dice_login: require('./DiceTown/diceLoginHandler'),
    dice_startGame: require('./DiceTown/startDiceGameHandler'),
    dice_keepDice: require('./DiceTown/keepDiceHandler'),
};
// Never trust old clients to disclose identities, inflict wounds or decide winners.
for (const type of ['expose','banSkill','unProtect','knife','attack','help','inter','trueDamage','skill','GameOver','Heal','skill10CantKill']) handlers[type]=knife.reject;
module.exports=handlers;
