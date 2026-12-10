// src/server/server6.js
const net = require('net');
const { argv } = require('yargs');
require('dotenv').config();
const debug = require('debug')('app:server');
const debugClients = require('debug')('app:clients');
const debugMessages = require('debug')('app:messages');

const { MESSAGE_TYPES, NOTIFICATION_EVENTS, CLIENT_ACTIONS } = require('../shared/constants');
const messageBuilder = require('../shared/messageBuilder');
const commands = require('../shared/commands');

// Configuration du serveur
const HOST = argv.host || process.env.HOST || '127.0.0.1';
const PORT = argv.port || process.env.PORT || 8080;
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
        const notFoundMsg = messageBuilder.createError(`Utilisateur "${recipientName}" non trouvé`);
        sender.socket.write(JSON.stringify(notFoundMsg) + '\n');
    }
}

function sendClientList(client) {
    const userList = Array.from(clients.values())
        .filter(c => c.username)
        .map(c => c.username);
    
    const listMsg = messageBuilder.createUserList(userList);
    client.socket.write(JSON.stringify(listMsg) + '\n');
}

const server = net.createServer((socket) => {
    const clientId = `${socket.remoteAddress}:${socket.remotePort}`;
    debug('Nouvelle connexion: %s', clientId);
    
    const client = { socket, username: null, id: clientId };
    clients.set(clientId, client);

    socket.on('data', (data) => {
        try {
            const messages = data.toString().split('\n').filter(Boolean);
            messages.forEach(msgStr => {
                try {
                    const msg = JSON.parse(msgStr);
                    debugMessages('Message reçu de %s: %o', clientId, msg);
                    
                    // Gestion des commandes
                    if (msg.type === 'command') {
                        commands.handleCommand(
                            msg.content,
                            socket,
                            clients,
                            client.username
                        );
                        return;
                    }

                    if (!client.username && msg.action === CLIENT_ACTIONS.HELLO) {
                        client.username = msg.username || `user_${clientId}`;
                        debugClients('Nouvel utilisateur connecté: %s', client.username);
                        
                        // Notification de connexion
                        const userList = Array.from(clients.values())
                            .filter(c => c.username)
                            .map(c => c.username);
                        
                        // Envoyer la notification à tous sauf au nouveau client
                        const joinNotification = messageBuilder.createNotification(
                            NOTIFICATION_EVENTS.USER_JOINED,
                            `${client.username} a rejoint le chat`,
                            userList
                        );
                        broadcast(joinNotification, clientId);
                        
                        // Envoyer un message de bienvenue au nouveau client
                        const welcomeMsg = messageBuilder.createNotification(
                            NOTIFICATION_EVENTS.WELCOME,
                            `Bienvenue sur le chat, ${client.username}!`,
                            userList
                        );
                        socket.write(JSON.stringify(welcomeMsg) + '\n');
                    } else if (client.username) {
                        switch (msg.action) {
                            case CLIENT_ACTIONS.BROADCAST:
                                const broadcastMsg = messageBuilder.createChatMessage(
                                    client.username,
                                    msg.content
                                );
                                broadcast(broadcastMsg, clientId);
                                break;
                                
                            case CLIENT_ACTIONS.SEND:
                                if (msg.recipient && msg.content) {
                                    const privateMsg = messageBuilder.createPrivateMessage(
                                        client.username,
                                        msg.recipient,
                                        msg.content
                                    );
                                    sendPrivateMessage(client, msg.recipient, privateMsg);
                                }
                                break;
                                
                            case CLIENT_ACTIONS.LIST:
                                sendClientList(client);
                                break;
                        }
                    }
                } catch (e) {
                    debug('Erreur de parsing du message: %s', e.message);
                }
            });
        } catch (e) {
            debug('Erreur de traitement: %s', e.message);
        }
    });

    socket.on('close', () => {
        if (client.username) {
            debugClients('Déconnexion: %s', client.username);
            
            // Notification de déconnexion
            const userList = Array.from(clients.values())
                .filter(c => c.username && c.id !== clientId)
                .map(c => c.username);
            
            const leaveNotification = messageBuilder.createNotification(
                NOTIFICATION_EVENTS.USER_LEFT,
                `${client.username} a quitté le chat`,
                userList
            );
            broadcast(leaveNotification, clientId);
        }
        clients.delete(clientId);
    });

    socket.on('error', (error) => {
        debug('Erreur de socket: %s', error.message);
    });
});

server.listen(PORT, HOST, () => {
    console.log(`Serveur démarré sur ${HOST}:${PORT}`);
    debug(`En attente de connexions sur ${HOST}:${PORT}`);
    console.log('Utilisation : node server2.js [--host IP] [--port PORT]');
    console.log(`  --host  Adresse IP d'écoute (défaut: ${HOST})`);
    console.log(`  --port  Port d'écoute (défaut: ${PORT})`);
});

// Gérer l'arrêt propre du serveur
process.on('SIGINT', () => {
    console.log('\nArrêt du serveur...');
    
    // Fermer toutes les connexions clients
    clients.forEach(client => {
        client.socket.end();
    });
    
    // Arrêter le serveur
    server.close(() => {
        console.log('Serveur arrêté');
        process.exit(0);
    });
});

module.exports = {
    server,
    broadcast,
    clients
};