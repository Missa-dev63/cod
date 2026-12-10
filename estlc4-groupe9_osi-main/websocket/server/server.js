const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');
const TD6Database = require('./db');

const DEFAULT_PORT = Number(process.env.PORT || 3636);

function createTD6Server(options = {}) {
    const port = options.port !== undefined ? options.port : DEFAULT_PORT;
    const dbPath = options.dbPath || path.join(__dirname, 'chat_td6.sqlite');
    const webDir = options.webDir || path.join(__dirname, '../web');

    const app = express();
    app.use(cors());
    app.use(express.static(webDir));

    const httpServer = http.createServer(app);
    const io = new Server(httpServer, {
        cors: { origin: '*', methods: ['GET', 'POST'] }
    });

    const db = new TD6Database(dbPath);
    const onlineUsers = new Map(); // username -> socket
    const socketUsers = new Map(); // socket.id -> username

    function getOnlineList() {
        return Array.from(onlineUsers.keys()).sort();
    }

    function emitToUser(username, payload) {
        const target = onlineUsers.get(username);
        if (target) {
            target.emit('message', payload);
        }
    }

    async function notifyGroupMembers(groupName, payload, excludeUsername = null) {
        const members = await db.getGroupMembers(groupName);
        for (const m of members) {
            if (m !== excludeUsername) {
                emitToUser(m, payload);
            }
        }
    }

    io.on('connection', (socket) => {
        socket.on('send', async (data) => {
            try {
                if (!data || typeof data !== 'object') {
                    return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Payload JSON invalide' });
                }

                const action = data.action;

                // 1. Connexion / Authentification + Restauration automatique de session
                if (action === 'connection' || action === 'client-hello' || action === 'client-auth') {
                    const username = (data.sender || data.username || '').trim();
                    const password = data.password || null;

                    if (!username) {
                        return socket.emit('message', {
                            action: 'server-hello-failed',
                            event: 'user.connectionFailed',
                            sender: 'server',
                            msg: 'Le nom d’utilisateur est obligatoire.'
                        });
                    }

                    if (onlineUsers.has(username)) {
                        return socket.emit('message', {
                            action: 'server-hello-failed',
                            event: 'user.connectionFailed',
                            sender: 'server',
                            msg: `Connexion refusée : le pseudo "${username}" est déjà connecté.`
                        });
                    }

                    const auth = await db.authenticateOrRegister(username, password);
                    if (!auth.ok) {
                        return socket.emit('message', {
                            action: 'server-hello-failed',
                            event: 'user.connectionFailed',
                            sender: 'server',
                            msg: auth.error
                        });
                    }

                    onlineUsers.set(username, socket);
                    socketUsers.set(socket.id, username);

                    // Restaurer automatiquement la session utilisateur depuis SQLite
                    const session = await db.buildUserSession(username);
                    const availableGroups = await db.listGroups(username);

                    socket.emit('message', {
                        action: 'server-hello-response',
                        event: 'user.connected',
                        sender: 'server',
                        username,
                        msg: `Bonjour ${username} ! Session restaurée.`,
                        users: getOnlineList(),
                        groups: availableGroups,
                        session
                    });

                    socket.broadcast.emit('message', {
                        action: 'server-notify-join',
                        event: 'user.new',
                        sender: username,
                        user: username,
                        msg: `${username} a rejoint le chat`,
                        users: getOnlineList()
                    });
                    return;
                }

                const sender = socketUsers.get(socket.id) || data.sender;
                if (!sender || !onlineUsers.has(sender)) {
                    socket.emit('message', {
                        action: 'server-error',
                        event: 'error.user.notConnected',
                        sender: 'server',
                        msg: 'Vous devez d’abord vous connecter.'
                    });
                    return;
                }

                switch (action) {
                    // 2. Broadcast général
                    case 'broadcast':
                    case 'client-broadcast': {
                        const content = (data.msg || data.content || '').trim();
                        if (!content) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Message vide.' });
                        }
                        await db.saveMessage({ sender, content, msgType: 'broadcast' });
                        const payload = {
                            action: 'server-broadcast',
                            event: 'user.broadcast',
                            sender,
                            msg: content,
                            timestamp: new Date().toISOString()
                        };
                        socket.broadcast.emit('message', payload);
                        socket.emit('message', { ...payload, self: true });
                        break;
                    }

                    // 3. Message privé
                    case 'send':
                    case 'client-send': {
                        const dest = (data.dest || data.recipient || '').trim();
                        const content = (data.msg || data.content || '').trim();
                        if (!dest || !content) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Destinataire et message requis.' });
                        }
                        if (!onlineUsers.has(dest)) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Utilisateur "${dest}" non connecté.` });
                        }
                        await db.saveMessage({ sender, recipient: dest, content, msgType: 'private' });
                        const payload = {
                            action: 'server-private',
                            event: 'user.private',
                            sender,
                            dest,
                            msg: content,
                            timestamp: new Date().toISOString()
                        };
                        emitToUser(dest, payload);
                        socket.emit('message', { ...payload, self: true });
                        break;
                    }

                    // 4. Liste des utilisateurs connectés
                    case 'list':
                    case 'client-list-clients': {
                        socket.emit('message', {
                            action: 'server-list-response',
                            event: 'user.list',
                            sender: 'server',
                            users: getOnlineList()
                        });
                        break;
                    }

                    // 5. Création de groupe (public ou privé)
                    case 'cgroupe': {
                        const groupName = (data.group || '').trim();
                        const visibility = data.visibility === 'private' ? 'private' : 'public';
                        if (!groupName) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Nom de groupe requis.' });
                        }
                        const existing = await db.getGroup(groupName);
                        if (existing) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Le groupe "${groupName}" existe déjà.` });
                        }
                        await db.createGroup(groupName, sender, visibility);
                        socket.emit('message', {
                            action: 'server-cgroupe-response',
                            event: 'group.created',
                            sender: 'server',
                            status: 'ok',
                            group: groupName,
                            visibility,
                            msg: `Groupe ${visibility} "${groupName}" créé avec succès.`,
                            groups: await db.listGroups(sender)
                        });
                        if (visibility === 'public') {
                            socket.broadcast.emit('message', {
                                action: 'server-group-notify',
                                event: 'group.publicCreated',
                                sender: 'server',
                                group: groupName,
                                visibility,
                                msg: `Nouveau groupe public "${groupName}" créé par ${sender}`
                            });
                        }
                        break;
                    }

                    // 6. Invitation dans un groupe (obligatoire pour les groupes privés)
                    case 'invite': {
                        const groupName = (data.group || '').trim();
                        const dest = (data.dest || '').trim();
                        const group = await db.getGroup(groupName);
                        if (!group) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Le groupe "${groupName}" n'existe pas.` });
                        }
                        const member = await db.isMember(groupName, sender);
                        if (!member) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Vous devez être membre de "${groupName}" pour inviter.` });
                        }
                        if (!dest) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Destinataire d’invitation requis.' });
                        }
                        await db.inviteUser(groupName, dest, sender);
                        emitToUser(dest, {
                            action: 'server-group-invitation',
                            event: 'group.invited',
                            sender,
                            group: groupName,
                            visibility: group.visibility,
                            msg: `${sender} vous a invité dans le groupe ${group.visibility} "${groupName}"`
                        });
                        socket.emit('message', {
                            action: 'server-invite-response',
                            event: 'group.inviteSent',
                            sender: 'server',
                            status: 'ok',
                            group: groupName,
                            dest,
                            msg: `Invitation envoyée à ${dest} pour "${groupName}".`
                        });
                        break;
                    }

                    // 7. Rejoindre un groupe (vérifie bannissement + invitation obligatoire si privé)
                    case 'join': {
                        const groupName = (data.group || '').trim();
                        const group = await db.getGroup(groupName);
                        if (!group) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Le groupe "${groupName}" n'existe pas.` });
                        }
                        const ban = await db.isBanned(groupName, sender);
                        if (ban) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Vous êtes banni du groupe "${groupName}" (${ban.reason || 'aucune raison'}).` });
                        }
                        if (await db.isMember(groupName, sender)) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Vous êtes déjà membre de "${groupName}".` });
                        }
                        const invited = await db.isInvited(groupName, sender);
                        if (group.visibility === 'private' && !invited) {
                            return socket.emit('message', {
                                action: 'server-error',
                                event: 'error.group.inviteRequired',
                                sender: 'server',
                                msg: `Le groupe "${groupName}" est privé : une invitation est obligatoire pour le rejoindre.`
                            });
                        }
                        await db.joinGroup(groupName, sender);
                        const history = await db.getGroupMessages(groupName);
                        socket.emit('message', {
                            action: 'server-join-response',
                            event: 'group.joined',
                            sender: 'server',
                            status: 'ok',
                            group: groupName,
                            visibility: group.visibility,
                            messages: history,
                            groups: await db.listGroups(sender),
                            msg: `Vous avez rejoint le groupe "${groupName}".`
                        });
                        await notifyGroupMembers(groupName, {
                            action: 'server-group-notify',
                            event: 'group.memberJoined',
                            sender: 'server',
                            group: groupName,
                            user: sender,
                            msg: `${sender} a rejoint le groupe "${groupName}"`
                        }, sender);
                        break;
                    }

                    // 8. Message dans un groupe
                    case 'gbroadcast': {
                        const groupName = (data.group || '').trim();
                        const content = (data.msg || data.content || '').trim();
                        const group = await db.getGroup(groupName);
                        if (!group) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Le groupe "${groupName}" n'existe pas.` });
                        }
                        if (!(await db.isMember(groupName, sender))) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Vous n'êtes pas membre du groupe "${groupName}".` });
                        }
                        if (!content) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Message vide.' });
                        }
                        await db.saveMessage({ sender, groupName, content, msgType: 'group' });
                        const payload = {
                            action: 'server-gbroadcast',
                            event: 'group.broadcast',
                            group: groupName,
                            sender,
                            msg: content,
                            timestamp: new Date().toISOString()
                        };
                        await notifyGroupMembers(groupName, payload);
                        break;
                    }

                    // 9. Membres d'un groupe
                    case 'members': {
                        const groupName = (data.group || '').trim();
                        const group = await db.getGroup(groupName);
                        if (!group) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Le groupe "${groupName}" n'existe pas.` });
                        }
                        const members = await db.getGroupMembers(groupName);
                        socket.emit('message', {
                            action: 'server-members-response',
                            event: 'group.members',
                            sender: 'server',
                            group: groupName,
                            owner: group.owner,
                            visibility: group.visibility,
                            members
                        });
                        break;
                    }

                    // 10. Historique des messages d'un groupe
                    case 'msgs': {
                        const groupName = (data.group || '').trim();
                        const group = await db.getGroup(groupName);
                        if (!group) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Le groupe "${groupName}" n'existe pas.` });
                        }
                        if (!(await db.isMember(groupName, sender))) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Accès refusé : vous n'êtes pas membre de "${groupName}".` });
                        }
                        const messages = await db.getGroupMessages(groupName);
                        socket.emit('message', {
                            action: 'server-msgs-response',
                            event: 'group.messages',
                            sender: 'server',
                            group: groupName,
                            messages
                        });
                        break;
                    }

                    // 11. Liste des groupes visibles pour l'utilisateur
                    case 'groups': {
                        const groups = await db.listGroups(sender);
                        socket.emit('message', {
                            action: 'server-groups-response',
                            event: 'group.list',
                            sender: 'server',
                            groups
                        });
                        break;
                    }

                    // 12. Quitter un groupe
                    case 'leave': {
                        const groupName = (data.group || '').trim();
                        if (!(await db.isMember(groupName, sender))) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Vous n'êtes pas membre de "${groupName}".` });
                        }
                        await db.leaveGroup(groupName, sender);
                        socket.emit('message', {
                            action: 'server-leave-response',
                            event: 'group.left',
                            sender: 'server',
                            status: 'ok',
                            group: groupName,
                            groups: await db.listGroups(sender),
                            msg: `Vous avez quitté le groupe "${groupName}".`
                        });
                        await notifyGroupMembers(groupName, {
                            action: 'server-group-notify',
                            event: 'group.memberLeft',
                            sender: 'server',
                            group: groupName,
                            user: sender,
                            msg: `${sender} a quitté le groupe "${groupName}"`
                        });
                        break;
                    }

                    // 13. Exclure (kick)
                    case 'kick': {
                        const groupName = (data.group || '').trim();
                        const dest = (data.dest || '').trim();
                        const reason = data.reason || 'Aucune raison fournie';
                        const group = await db.getGroup(groupName);
                        if (!group || group.owner !== sender) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Seul le propriétaire du groupe peut exclure un membre.' });
                        }
                        await db.kickUser(groupName, dest, sender, reason);
                        emitToUser(dest, {
                            action: 'server-group-kicked',
                            event: 'group.kicked',
                            sender: 'server',
                            group: groupName,
                            reason,
                            msg: `Vous avez été exclu du groupe "${groupName}" (${reason})`
                        });
                        socket.emit('message', {
                            action: 'server-kick-response',
                            event: 'group.kickOk',
                            sender: 'server',
                            status: 'ok',
                            group: groupName,
                            dest,
                            reason,
                            msg: `${dest} a été exclu de "${groupName}".`
                        });
                        break;
                    }

                    // 14. Bannir (ban)
                    case 'ban': {
                        const groupName = (data.group || '').trim();
                        const dest = (data.dest || '').trim();
                        const reason = data.reason || 'Aucune raison fournie';
                        const group = await db.getGroup(groupName);
                        if (!group || group.owner !== sender) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Seul le propriétaire du groupe peut bannir un membre.' });
                        }
                        await db.banUser(groupName, dest, sender, reason);
                        emitToUser(dest, {
                            action: 'server-group-banned',
                            event: 'group.banned',
                            sender: 'server',
                            group: groupName,
                            reason,
                            msg: `Vous avez été banni définitivement du groupe "${groupName}" (${reason})`
                        });
                        socket.emit('message', {
                            action: 'server-ban-response',
                            event: 'group.banOk',
                            sender: 'server',
                            status: 'ok',
                            group: groupName,
                            dest,
                            reason,
                            msg: `${dest} a été banni de "${groupName}".`
                        });
                        break;
                    }

                    // 15. Débannir (unban)
                    case 'unban': {
                        const groupName = (data.group || '').trim();
                        const dest = (data.dest || '').trim();
                        const group = await db.getGroup(groupName);
                        if (!group || group.owner !== sender) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: 'Seul le propriétaire du groupe peut débannir un utilisateur.' });
                        }
                        await db.unbanUser(groupName, dest, sender);
                        socket.emit('message', {
                            action: 'server-unban-response',
                            event: 'group.unbanOk',
                            sender: 'server',
                            status: 'ok',
                            group: groupName,
                            dest,
                            msg: `${dest} a été débanni de "${groupName}".`
                        });
                        break;
                    }

                    // 16. Historique des évènements d'un groupe (states)
                    case 'states': {
                        const groupName = (data.group || '').trim();
                        const group = await db.getGroup(groupName);
                        if (!group) {
                            return socket.emit('message', { action: 'server-error', event: 'error', sender: 'server', msg: `Le groupe "${groupName}" n'existe pas.` });
                        }
                        const states = await db.getGroupEvents(groupName);
                        socket.emit('message', {
                            action: 'server-states-response',
                            event: 'group.states',
                            sender: 'server',
                            group: groupName,
                            states
                        });
                        break;
                    }

                    // 17. Gestion de session : sauvegarder, télécharger, supprimer
                    case 'save-session': {
                        const snapshot = await db.saveUserSession(sender);
                        socket.emit('message', {
                            action: 'server-session-saved',
                            event: 'session.saved',
                            sender: 'server',
                            status: 'ok',
                            savedAt: snapshot.exportedAt,
                            msg: 'Session sauvegardée avec succès dans SQLite.'
                        });
                        break;
                    }

                    case 'download-session': {
                        const snapshot = await db.getSavedUserSession(sender);
                        socket.emit('message', {
                            action: 'server-session-download',
                            event: 'session.download',
                            sender: 'server',
                            status: 'ok',
                            session: snapshot,
                            msg: 'Session prête au téléchargement.'
                        });
                        break;
                    }

                    case 'delete-session': {
                        await db.deleteUserSession(sender);
                        socket.emit('message', {
                            action: 'server-session-deleted',
                            event: 'session.deleted',
                            sender: 'server',
                            status: 'ok',
                            msg: 'Session et historique privé supprimés.'
                        });
                        break;
                    }

                    // 18. Déconnexion volontaire
                    case 'quit':
                    case 'client-quit': {
                        await db.saveUserSession(sender);
                        socket.emit('message', {
                            action: 'server-quit-response',
                            event: 'user.quitOk',
                            sender: 'server',
                            msg: 'Session sauvegardée. Au revoir !'
                        });
                        socket.disconnect(true);
                        break;
                    }

                    default:
                        socket.emit('message', {
                            action: 'server-error',
                            event: 'error.action.notSupported',
                            sender: 'server',
                            msg: `Action non supportée : ${action}`
                        });
                }
            } catch (err) {
                socket.emit('message', {
                    action: 'server-error',
                    event: 'error.internal',
                    sender: 'server',
                    msg: `Erreur serveur : ${err.message}`
                });
            }
        });

        socket.on('disconnect', async () => {
            const username = socketUsers.get(socket.id);
            if (username) {
                socketUsers.delete(socket.id);
                onlineUsers.delete(username);
                try {
                    await db.saveUserSession(username);
                } catch (_) { /* ignore on shutdown */ }
                io.emit('message', {
                    action: 'server-notify-leave',
                    event: 'user.quit',
                    sender: username,
                    user: username,
                    msg: `${username} a quitté le chat`,
                    users: getOnlineList()
                });
            }
        });
    });

    async function start() {
        await db.init();
        return new Promise((resolve) => {
            httpServer.listen(port, () => {
                const addr = httpServer.address();
                resolve(addr);
            });
        });
    }

    async function stop() {
        io.close();
        await new Promise((resolve) => httpServer.close(resolve));
        await db.close();
    }

    return { app, httpServer, io, db, start, stop };
}

if (require.main === module) {
    const server = createTD6Server();
    server.start().then((addr) => {
        console.log(`🚀 Serveur TD6 WebSocket + Interface Web démarré sur http://localhost:${addr.port}`);
    }).catch((err) => {
        console.error('Erreur démarrage serveur TD6:', err);
        process.exit(1);
    });

    process.on('SIGINT', async () => {
        await server.stop();
        process.exit(0);
    });
}

module.exports = { createTD6Server };
