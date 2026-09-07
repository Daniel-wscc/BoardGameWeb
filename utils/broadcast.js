function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function broadcast(wss, data, gameType) {
    var json = JSON.stringify(data);
    wss.clients.forEach(function(client) {
        if (!gameType || client.gameType === gameType) {
            client.send(json);
        }
    });
}

module.exports = { broadcast, escapeHtml };
