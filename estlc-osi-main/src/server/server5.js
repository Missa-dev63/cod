const net = require('net');
require('dotenv').config();

const debug = require('debug')('app:server');
const debugClients = require('debug')('app:clients');
const debugMessages = require('debug')('app:messages');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = process.env.PORT || 8080;
const clients = new Map();

function broadcast(msg, excludeId = null) {
    const data = JSON.stringify(msg) + '\n';
    clients.forEach((client, id) => {
        if (id !== excludeId && client.username) {
            client.socket.write(data);
        }
    });
    debugMessages('Message broadcast: %o', msg);
}

function sendPrivateMessage(sender, recipientName, message) {
    let recipientFound = false;
    clients.forEach((client, id) => {
        if (client.username === recipientName) {
            client.socket.write(JSON.stringify(message) + '\n');
            recipientFound = true;
        }
    });
    
    if (!recipientFound) {
        const notFoundMsg = {
            type: 'error',
            message: `Utilisateur "${recipientName}" non trouvé`
        };
        sender.socket.write(JSON.stringify(notFoundMsg) + '\n');
    }
}

function sendClientList(client) {
    const userList = Array.from(clients.values())
        .filter(c => c.username)
        .map(c => c.username);
    
    const listMsg = {
        type: 'user-list',
        users: userList,
        timestamp: new Date().toISOString()
    };
    
    client.socket.write(JSON.stringify(listMsg) + '\n');
}

const server = net.createServer((socket) => {
    const clientId = `${socket.remoteAddress}:${socket.remotePort}`;
    debug('Nouvelle connexion: %s', clientId);
    
    const client = { socket, username: null, id: clientId };
    clients.set(clientId, client);

    socket.on('data', (data) => {
        try {
            const msg = JSON.parse(data.toString().trim());
            debugMessages('Message reçu de %s: %o', clientId, msg);
            
            if (!client.username && msg.action === 'client-hello') {
                client.username = msg.username || `user_${clientId}`;
                debugClients('Nouvel utilisateur connecté: %s', client.username);
                
                broadcast({ 
                    type: 'notification', 
                    message: `${client.username} a rejoint` 
                }, clientId);
            } else if (client.username) {
                switch (msg.action) {
                    case 'client-broadcast':
                        broadcast({ 
                            type: 'message',
                            sender: client.username,
                            content: msg.content,
                            timestamp: msg.timestamp
                        });
                        break;
                        
                    case 'client-send':
                        if (msg.recipient && msg.content) {
                            sendPrivateMessage(client, msg.recipient, {
                                type: 'private',
                                sender: client.username,
                                content: msg.content,
                                timestamp: msg.timestamp
                            });
                        }
                        break;
                        
                    case 'client-list':
                        sendClientList(client);
                        break;
                }
            }
        } catch (e) { 
            debug('Erreur de traitement: %s', e.message); 
        }
    });

    socket.on('end', () => {
        if (client.username) {
            debugClients('Déconnexion: %s', client.username);
            broadcast({ 
                type: 'notification', 
                message: `${client.username} a quitté` 
            });
        }
        clients.delete(clientId);
    });

    socket.on('error', (error) => {
        debug('Erreur de socket: %s', error.message);
    });
});

server.listen(PORT, HOST, () => {
    debug(`Serveur démarré sur ${HOST}:${PORT}`);
});

process.on('SIGINT', () => {
    debug('Arrêt du serveur...');
    server.close(() => {
        debug('Serveur arrêté');
        process.exit(0);
    });
});