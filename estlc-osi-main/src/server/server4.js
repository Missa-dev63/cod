// src/server/server2.js
const net = require('net');
require('dotenv').config();

const debug = require('debug')('app:server');
const debugClients = require('debug')('app:clients');
const debugMessages = require('debug')('app:messages');

const HOST = process.env.HOST || '127.0.0.1';
const PORT = process.env.PORT || 8080;
const clients = new Map();

const server = net.createServer((socket) => {
    const clientId = `${socket.remoteAddress}:${socket.remotePort}`;
    debug('Nouvelle connexion: %s', clientId);
    
    clients.set(clientId, { socket, username: null });

    socket.on('data', (data) => {
        try {
            const msg = JSON.parse(data.toString().trim());
            const client = clients.get(clientId);
            debugMessages('Message reçu de %s: %o', clientId, msg);
            
            if (!client.username && msg.action === 'client-hello') {
                client.username = msg.username || `user_${clientId}`;
                debugClients('Nouvel utilisateur connecté: %s', client.username);
                
                broadcast({ 
                    type: 'notification', 
                    message: `${client.username} a rejoint` 
                });
            } else if (client.username) {
                if (msg.action === 'client-broadcast') {
                    broadcast({ 
                        type: 'message', 
                        sender: client.username, 
                        content: msg.content 
                    });
                }
            }
        } catch (e) { 
            debug('Erreur de traitement: %s', e.message); 
        }
    });

    socket.on('end', () => {
        const client = clients.get(clientId);
        if (client?.username) {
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

function broadcast(msg, excludeId = null) {
    const data = JSON.stringify(msg) + '\n';
    clients.forEach((client, id) => {
        if (id !== excludeId && client.username) {
            client.socket.write(data);
        }
    });
    debugMessages('Message broadcast: %o', msg);
}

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