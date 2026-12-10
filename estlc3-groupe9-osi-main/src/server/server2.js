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

// Fonctions utilitaires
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

function notifyGroupMembers(groupName, notification, excludeUser = null) {
    const groupInfo = groups.get(groupName);
    if (!groupInfo) return false;

    let delivered = false;
    groupInfo.members.forEach(username => {
        if (username !== excludeUser) {
            const memberClient = Array.from(clients.values())
                .find(c => c.username === username);
            if (memberClient) {
                sendToClient(memberClient.socket, notification);
                delivered = true;
            }
        }
    });
    return delivered;
}

// Gestion des groupes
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
        history: [{
            type: 'create',
            user: sender,
            timestamp: new Date().toISOString()
        }]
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
    groupInfo.history.push({
        type: 'join',
        user: sender,
        timestamp: new Date().toISOString()
    });

    // Répondre au client
    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.JOIN,
        group: group,
        message: `Vous avez rejoint le groupe ${group}`
    });

    // Notifier les autres membres du groupe
    notifyGroupMembers(group, {
        type: 'group',
        action: 'notification',
        group: group,
        message: `${sender} a rejoint le groupe`,
        timestamp: new Date().toISOString()
    }, sender);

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
        type: 'message',
        user: sender,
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

function handleListGroupMembers(client, message) {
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

    if (!groupInfo.members.has(sender)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous n'êtes pas membre du groupe ${group}`
        });
    }

    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.MEMBERS,
        group: group,
        members: Array.from(groupInfo.members),
        message: `Liste des membres du groupe ${group}`
    });
}

function handleListGroupMessages(client, message) {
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

    if (!groupInfo.members.has(sender)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous n'êtes pas membre du groupe ${group}`
        });
    }

    // Filtrer pour ne garder que les messages
    const messages = groupInfo.history.filter(event => event.type === 'message');

    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.MESSAGES,
        group: group,
        history: messages,
        message: `Historique du groupe ${group}`
    });
}

function handleLeaveGroup(client, message) {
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

    if (!groupInfo.members.has(sender)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous n'êtes pas membre du groupe ${group}`
        });
    }

    // Si c'est le propriétaire, supprimer le groupe
    if (groupInfo.owner === sender) {
        groups.delete(group);
        
        // Notifier tous les membres
        notifyGroupMembers(group, {
            type: 'group',
            action: 'notification',
            group: group,
            message: `Le groupe a été supprimé par le propriétaire`,
            timestamp: new Date().toISOString()
        });
        
        sendToClient(client.socket, {
            type: 'group',
            action: GROUP_ACTIONS.LEAVE,
            group: group,
            message: `Vous avez supprimé le groupe ${group}`
        });
    } else {
        // Sinon, juste retirer le membre
        groupInfo.members.delete(sender);
        
        // Ajouter à l'historique
        groupInfo.history.push({
            type: 'leave',
            user: sender,
            timestamp: new Date().toISOString()
        });
        
        // Notifier les autres membres
        notifyGroupMembers(group, {
            type: 'group',
            action: 'notification',
            group: group,
            message: `${sender} a quitté le groupe`,
            timestamp: new Date().toISOString()
        }, sender);
        
        sendToClient(client.socket, {
            type: 'group',
            action: GROUP_ACTIONS.LEAVE,
            group: group,
            message: `Vous avez quitté le groupe ${group}`
        });
    }
}

function handleInviteToGroup(client, message) {
    const { group, sender, dest } = message;
    
    if (!group || !dest) {
        return sendToClient(client.socket, {
            type: 'error',
            message: 'Nom de groupe et destinataire requis'
        });
    }

    const groupInfo = groups.get(group);
    if (!groupInfo) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Le groupe ${group} n'existe pas`
        });
    }

    // Vérifier que l'expéditeur est membre du groupe
    if (!groupInfo.members.has(sender)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous devez être membre du groupe pour inviter quelqu'un`
        });
    }

    // Vérifier si l'utilisateur à inviter existe
    const targetClient = Array.from(clients.values())
        .find(c => c.username === dest);
    
    if (!targetClient) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `L'utilisateur ${dest} n'est pas connecté`
        });
    }

    // Envoyer l'invitation
    sendToClient(targetClient.socket, {
        type: 'group',
        action: 'invitation',
        group: group,
        from: sender,
        message: `${sender} vous invite à rejoindre le groupe ${group}`,
        timestamp: new Date().toISOString()
    });

    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.INVITE,
        group: group,
        dest: dest,
        message: `Invitation envoyée à ${dest} pour rejoindre le groupe ${group}`
    });
}

function handleKickFromGroup(client, message) {
    const { group, sender, dest, reason = '' } = message;
    
    if (!group || !dest) {
        return sendToClient(client.socket, {
            type: 'error',
            message: 'Nom de groupe et destinataire requis'
        });
    }

    const groupInfo = groups.get(group);
    if (!groupInfo) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Le groupe ${group} n'existe pas`
        });
    }

    // Vérifier que l'expéditeur est le propriétaire
    if (groupInfo.owner !== sender) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Seul le propriétaire peut exclure des membres`
        });
    }

    // Vérifier que la cible n'est pas le propriétaire
    if (dest === sender) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous ne pouvez pas vous exclure vous-même`
        });
    }

    // Vérifier que la cible est membre
    if (!groupInfo.members.has(dest)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `L'utilisateur ${dest} n'est pas membre du groupe`
        });
    }

    // Exclure le membre
    groupInfo.members.delete(dest);
    
    // Ajouter à l'historique
    groupInfo.history.push({
        type: 'kick',
        user: dest,
        by: sender,
        reason: reason,
        timestamp: new Date().toISOString()
    });
    
    // Notifier le membre exclu
    const targetClient = Array.from(clients.values())
        .find(c => c.username === dest);
    
    if (targetClient) {
        sendToClient(targetClient.socket, {
            type: 'group',
            action: 'kicked',
            group: group,
            reason: reason || 'Aucune raison fournie',
            message: `Vous avez été exclu du groupe ${group}${reason ? ` (${reason})` : ''}`
        });
    }
    
    // Notifier les autres membres
    notifyGroupMembers(group, {
        type: 'group',
        action: 'notification',
        group: group,
        message: `${dest} a été exclu du groupe${reason ? ` (${reason})` : ''}`,
        timestamp: new Date().toISOString()
    }, dest);
    
    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.KICK,
        group: group,
        dest: dest,
        message: `Vous avez exclu ${dest} du groupe ${group}${reason ? ` (${reason})` : ''}`
    });
}

function handleBanFromGroup(client, message) {
    const { group, sender, dest, reason = '' } = message;
    
    if (!group || !dest) {
        return sendToClient(client.socket, {
            type: 'error',
            message: 'Nom de groupe et destinataire requis'
        });
    }

    const groupInfo = groups.get(group);
    if (!groupInfo) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Le groupe ${group} n'existe pas`
        });
    }

    // Vérifier que l'expéditeur est le propriétaire
    if (groupInfo.owner !== sender) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Seul le propriétaire peut bannir des membres`
        });
    }

    // Vérifier que la cible n'est pas le propriétaire
    if (dest === sender) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous ne pouvez pas vous bannir vous-même`
        });
    }

    // Ajouter au bannissement
    groupInfo.banned.add(dest);
    
    // Exclure si membre
    if (groupInfo.members.has(dest)) {
        groupInfo.members.delete(dest);
    }
    
    // Ajouter à l'historique
    groupInfo.history.push({
        type: 'ban',
        user: dest,
        by: sender,
        reason: reason,
        timestamp: new Date().toISOString()
    });
    
    // Notifier le membre banni
    const targetClient = Array.from(clients.values())
        .find(c => c.username === dest);
    
    if (targetClient) {
        sendToClient(targetClient.socket, {
            type: 'group',
            action: 'banned',
            group: group,
            reason: reason || 'Aucune raison fournie',
            message: `Vous avez été banni du groupe ${group}${reason ? ` (${reason})` : ''}`
        });
    }
    
    // Notifier les autres membres
    notifyGroupMembers(group, {
        type: 'group',
        action: 'notification',
        group: group,
        message: `${dest} a été banni du groupe${reason ? ` (${reason})` : ''}`,
        timestamp: new Date().toISOString()
    }, dest);
    
    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.BAN,
        group: group,
        dest: dest,
        message: `Vous avez banni ${dest} du groupe ${group}${reason ? ` (${reason})` : ''}`
    });
}

function handleUnbanFromGroup(client, message) {
    const { group, sender, dest } = message;
    
    if (!group || !dest) {
        return sendToClient(client.socket, {
            type: 'error',
            message: 'Nom de groupe et destinataire requis'
        });
    }

    const groupInfo = groups.get(group);
    if (!groupInfo) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Le groupe ${group} n'existe pas`
        });
    }

    // Vérifier que l'expéditeur est le propriétaire
    if (groupInfo.owner !== sender) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Seul le propriétaire peut débannir des membres`
        });
    }

    // Vérifier que la cible est effectivement bannie
    if (!groupInfo.banned.has(dest)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `L'utilisateur ${dest} n'est pas banni de ce groupe`
        });
    }

    // Retirer du bannissement
    groupInfo.banned.delete(dest);
    
    // Ajouter à l'historique
    groupInfo.history.push({
        type: 'unban',
        user: dest,
        by: sender,
        timestamp: new Date().toISOString()
    });
    
    // Notifier le membre débanni
    const targetClient = Array.from(clients.values())
        .find(c => c.username === dest);
    
    if (targetClient) {
        sendToTargetClient(targetClient.socket, {
            type: 'group',
            action: 'unbanned',
            group: group,
            message: `Vous avez été débanni du groupe ${group}`
        });
    }
    
    // Notifier les autres membres
    notifyGroupMembers(group, {
        type: 'group',
        action: 'notification',
        group: group,
        message: `${dest} a été débanni du groupe`,
        timestamp: new Date().toISOString()
    }, dest);
    
    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.UNBAN,
        group: group,
        dest: dest,
        message: `Vous avez débanni ${dest} du groupe ${group}`
    });
}

function handleListGroupStates(client, message) {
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

    if (!groupInfo.members.has(sender)) {
        return sendToClient(client.socket, {
            type: 'error',
            message: `Vous n'êtes pas membre du groupe ${group}`
        });
    }

    // Formater l'historique pour l'affichage
    const formattedHistory = groupInfo.history.map(event => {
        switch (event.type) {
            case 'create':
                return {
                    type: 'event',
                    timestamp: event.timestamp,
                    details: `Création du groupe par ${event.user}`
                };
            case 'join':
                return {
                    type: 'event',
                    timestamp: event.timestamp,
                    details: `${event.user} a rejoint le groupe`
                };
            case 'leave':
                return {
                    type: 'event',
                    timestamp: event.timestamp,
                    details: `${event.user} a quitté le groupe`
                };
            case 'kick':
                return {
                    type: 'event',
                    timestamp: event.timestamp,
                    details: `${event.user} a été exclu par ${event.by}${event.reason ? ` (${event.reason})` : ''}`
                };
            case 'ban':
                return {
                    type: 'event',
                    timestamp: event.timestamp,
                    details: `${event.user} a été banni par ${event.by}${event.reason ? ` (${event.reason})` : ''}`
                };
            case 'unban':
                return {
                    type: 'event',
                    timestamp: event.timestamp,
                    details: `${event.user} a été débanni par ${event.by}`
                };
            default:
                return null;
        }
    }).filter(Boolean); // Filtrer les entrées nulles

    sendToClient(client.socket, {
        type: 'group',
        action: GROUP_ACTIONS.STATES,
        group: group,
        states: formattedHistory,
        message: `Historique des états du groupe ${group}`
    });
}

// Création du serveur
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
                            case GROUP_ACTIONS.MEMBERS:
                                handleListGroupMembers(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.MESSAGES:
                                handleListGroupMessages(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.LEAVE:
                                handleLeaveGroup(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.INVITE:
                                handleInviteToGroup(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.KICK:
                                handleKickFromGroup(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.BAN:
                                handleBanFromGroup(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.UNBAN:
                                handleUnbanFromGroup(client, { ...msg, sender: client.username });
                                return;
                            case GROUP_ACTIONS.STATES:
                                handleListGroupStates(client, { ...msg, sender: client.username });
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
                    // Si c'est le propriétaire, supprimer le groupe
                    if (groupData.owner === client.username) {
                        // Notifier les membres avant de supprimer
                        notifyGroupMembers(groupName, {
                            type: 'group',
                            action: 'notification',
                            group: groupName,
                            message: `Le groupe a été supprimé (propriétaire déconnecté)`,
                            timestamp: new Date().toISOString()
                        });
                        groups.delete(groupName);
                        debugGroups(`Groupe ${groupName} supprimé (propriétaire déconnecté)`);
                    } else {
                        // Sinon, juste retirer le membre
                        groupData.members.delete(client.username);
                        // Ajouter à l'historique
                        groupData.history.push({
                            type: 'leave',
                            user: client.username,
                            timestamp: new Date().toISOString()
                        });
                        // Notifier les autres membres
                        notifyGroupMembers(groupName, {
                            type: 'group',
                            action: 'notification',
                            group: groupName,
                            message: `${client.username} s'est déconnecté`,
                            timestamp: new Date().toISOString()
                        });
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

// Démarrer le serveur
server.listen(PORT, HOST, () => {
    console.log(`Serveur démarré sur ${HOST}:${PORT}`);
    console.log('Utilisation : node server10.js [--host IP] [--port PORT]');
    console.log(`  --host  Adresse IP d'écoute (défaut: ${HOST})`);
    console.log(`  --port  Port d'écoute (défaut: ${PORT})`);
});

// Gestion de l'arrêt propre du serveur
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