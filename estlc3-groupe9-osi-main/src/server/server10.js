const net = require('net');
const { argv } = require('yargs');
require('dotenv').config();
const debug = require('debug')('app:server');
const debugClients = require('debug')('app:clients');
const debugMessages = require('debug')('app:messages');
const debugGroups = require('debug')('app:groups');

const { MESSAGE_TYPES, NOTIFICATION_EVENTS, CLIENT_ACTIONS, GROUP_ACTIONS } = require('../shared/constants');
const messageBuilder = require('../shared/messageBuilder');
const commands = require('../shared/commands');

// Configuration du serveur
const HOST = argv.host || process.env.HOST || '127.0.0.1';
const PORT = argv.port || process.env.PORT || 8080;
const clients = new Map();
const groups = new Map();

function sendToClient(socket, message) {
    if (socket && !socket.destroyed) {
        socket.write(JSON.stringify(message) + '\n');
    }
}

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
    clients.forEach((client) => {
        if (client.username === recipientName) {
            sendToClient(client.socket, message);
            recipientFound = true;
        }
    });
    
    if (!recipientFound) {
        const notFoundMsg = messageBuilder.createError(`Utilisateur "${recipientName}" non trouvé`);
        sendToClient(sender.socket, notFoundMsg);
    }
}

function sendClientList(client) {
    const userList = Array.from(clients.values())
        .filter(c => c.username)
        .map(c => c.username);
    
    const listMsg = messageBuilder.createUserList(userList);
    sendToClient(client.socket, listMsg);
}

function handleCreateGroup(client, message) {
    const { group, sender } = message;
    
    if (!group) {
        return sendToClient(client.socket, {
            type: 'error',
            message: 'Nom de groupe manquant'
        });
    }

    if (groups.has(group)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Le groupe ${group} existe déjà`
        });
    }

    // Créer le groupe
    groups.set(group, {
        owner: sender,
        members: new Set([sender]),
        banned: new Set(),
        history: []
    });

    // Répondre au client
    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.CREATE,
        group: group,
        message: `Groupe ${group} créé avec succès`
    });

    debugGroups(`Groupe créé: ${group} par ${sender}`);
}

function handleJoinGroup(client, message) {
    const { group, sender } = message;
    
    if (!group) {
        return sendToClient(client.socket, {
            type: 'error',
            message: 'Nom de groupe manquant'
        });
    }

    const groupInfo = groups.get(group);
    if (!groupInfo) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Le groupe ${group} n'existe pas`
        });
    }

    if (groupInfo.banned.has(sender)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous avez été banni du groupe ${group}`
        });
    }

    if (groupInfo.members.has(sender)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous êtes déjà membre du groupe ${group}`
        });
    }

    // Ajouter l'utilisateur au groupe
    groupInfo.members.add(sender);

    // Répondre au client
    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.JOIN,
        group: group,
        message: `Vous avez rejoint le groupe ${group}`
    });

    // Notifier les autres membres du groupe
    const notification = {
        type: 'group',
        action: 'notification',
        group: group,
        message: `${sender} a rejoint le groupe`,
        timestamp: new Date().toISOString()
    };

    groupInfo.members.forEach(username => {
        if (username !== sender) {
            const memberClient = Array.from(clients.values())
                .find(c => c.username === username);
            if (memberClient) {
                sendToClient(memberClient.socket, notification);
            }
        }
    });

    debugGroups(`${sender} a rejoint le groupe ${group}`);
}

function handleGroupBroadcast(client, message) {
    const { group, sender, msg } = message;
    
    if (!group || !msg) {
        return sendToClient(client.socket, {
            type: 'error',
            message: 'Nom de groupe et message requis'
        });
    }

    const groupInfo = groups.get(group);
    if (!groupInfo) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Le groupe ${group} n'existe pas`
        });
    }

    if (!groupInfo.members.has(sender)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous n'êtes pas membre du groupe ${group}`
        });
    }

    // Préparer le message de diffusion
    const broadcastMsg = {
        type: 'group',
        action: GROUP_ACTIONS.BROADCAST,
        group: group,
        sender: sender,
        msg: msg,
        timestamp: new Date().toISOString()
    };

    // Diffuser le message à tous les membres du groupe
    let delivered = false;
    groupInfo.members.forEach(username => {
        const memberClient = Array.from(clients.values())
            .find(c => c.username === username);
        if (memberClient) {
            sendToClient(memberClient.socket, broadcastMsg);
            delivered = true;
        }
    });

    // Ajouter le message à l'historique du groupe
    groupInfo.history.push({
        sender: sender,
        content: msg,
        timestamp: new Date().toISOString()
    });

    // Confirmation à l'expéditeur
    if (delivered) {
        sendToClient(client.socket, {
            type: 'group',
            action: GROUP_ACTIONS.BROADCAST,
            group: group,
            status: 'delivered'
        });
    }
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
                    
                    // Gestion des messages de groupe
                    if (msg.type === 'group') {
                        switch (msg.action) {
                            case GROUP_ACTIONS.CREATE:
                                handleCreateGroup(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.JOIN:
                                handleJoinGroup(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.BROADCAST:
                                handleGroupBroadcast(client, { ...msg, sender: client.username });
                                return;
                            default:
                                sendToClient(socket, {
                                    type: 'error',
                                    message: 'Action de groupe non reconnue'
                                });
                                return;
                        }
                    }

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
                        sendToClient(socket, welcomeMsg);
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
            
            // Retirer le client des groupes
            groups.forEach((groupData, groupName) => {
                if (groupData.members.has(client.username)) {
                    groupData.members.delete(client.username);
                    
                    // Si le propriétaire se déconnecte, supprimer le groupe
                    if (groupData.owner === client.username) {
                        groups.delete(groupName);
                        debugGroups(`Groupe ${groupName} supprimé (propriétaire déconnecté)`);
                    }
                }
            });
            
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
    clients,
    groups
};