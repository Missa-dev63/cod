const net = require('net');
const path = require('path');
const { argv } = require('yargs');
require('dotenv').config();
const debug = require('debug')('app:server');

const ChatDatabase = require('./db');
const { createKeyPair, deriveSharedKey, encryptPayload, decryptPayload } = require('../shared/crypto');

const DEFAULT_HOST = argv.host || process.env.HOST || '127.0.0.1';
const DEFAULT_PORT = Number(argv.port || process.env.PORT || 8080);

function createTD5Server(options = {}) {
    const host = options.host || DEFAULT_HOST;
    const port = options.port !== undefined ? options.port : DEFAULT_PORT;
    const dbPath = options.dbPath || path.join(__dirname, '../../chat_td5.sqlite');

    const db = new ChatDatabase(dbPath);
    const clients = new Map(); // clientId -> { id, socket, username, sharedKey, ecdh }
    const groups = new Map();  // groupName -> { owner, members: Set, invited: Set, banned: Set, history: [], states: [] }

    function send(client, payload) {
        if (!client || !client.socket || client.socket.destroyed) return;
        const out = client.sharedKey ? encryptPayload(payload, client.sharedKey) : payload;
        client.socket.write(JSON.stringify(out) + '\n');
    }

    function sendRaw(socket, payload) {
        if (socket && !socket.destroyed) {
            socket.write(JSON.stringify(payload) + '\n');
        }
    }

    function findClientByUsername(username) {
        for (const c of clients.values()) {
            if (c.username === username) return c;
        }
        return null;
    }

    function getOnlineUsers() {
        return Array.from(clients.values()).filter((c) => c.username).map((c) => c.username);
    }

    function broadcast(payload, excludeId = null) {
        clients.forEach((c, id) => {
            if (id !== excludeId && c.username) {
                send(c, payload);
            }
        });
    }

    function notifyGroup(groupName, payload, excludeUsername = null) {
        const g = groups.get(groupName);
        if (!g) return;
        g.members.forEach((memberName) => {
            if (memberName !== excludeUsername) {
                const target = findClientByUsername(memberName);
                if (target) send(target, payload);
            }
        });
    }

    function recordGroupState(groupName, event, details) {
        const g = groups.get(groupName);
        if (!g) return;
        g.states.push({
            event,
            details,
            timestamp: new Date().toISOString()
        });
    }

    async function handleMessage(client, msg) {
        const action = msg.action;

        // 1. Échange de clés ECDH (toujours en clair avant établissement du secret)
        if (action === 'ecdh-init') {
            if (!msg.publicKey) {
                return sendRaw(client.socket, { type: 'error', action: 'ecdh-error', message: 'Clé publique ECDH manquante' });
            }
            const { ecdh, publicKey } = createKeyPair();
            client.ecdh = ecdh;
            const sharedKey = deriveSharedKey(ecdh, msg.publicKey);
            sendRaw(client.socket, {
                type: 'security',
                action: 'ecdh-ready',
                publicKey
            });
            client.sharedKey = sharedKey;
            debug('Canal chiffré ECDH + AES-256-CBC établi pour %s', client.id);
            return;
        }

        // 2. Authentification (SQLite + bcrypt)
        if (action === 'client-auth' || action === 'client-hello') {
            const username = (msg.username || msg.sender || '').trim();
            const password = msg.password;

            if (!username) {
                return send(client, { type: 'error', action: 'auth-failed', message: 'Nom d’utilisateur requis.' });
            }
            if (findClientByUsername(username)) {
                return send(client, { type: 'error', action: 'auth-failed', message: `L'utilisateur "${username}" est déjà connecté.` });
            }

            if (password !== undefined) {
                const authRes = await db.authenticateUser(username, String(password));
                if (!authRes.ok) {
                    return send(client, { type: 'error', action: 'auth-failed', message: authRes.error });
                }
            }

            client.username = username;
            const usersOnline = getOnlineUsers();
            const history = await db.getUserHistory(username, 20);

            send(client, {
                type: 'notification',
                action: 'auth-success',
                event: 'welcome',
                username,
                message: `Bienvenue sur le chat sécurisé, ${username} !`,
                usersOnline,
                history: history.reverse()
            });

            broadcast({
                type: 'notification',
                action: 'server-notify-join',
                event: 'user-joined',
                sender: username,
                message: `${username} a rejoint le chat`,
                usersOnline
            }, client.id);
            return;
        }

        if (!client.username) {
            return send(client, { type: 'error', message: 'Veuillez vous authentifier avant d’envoyer des commandes.' });
        }

        const sender = client.username;

        // 3. Actions de messagerie générale
        switch (action) {
            case 'client-broadcast':
            case 'broadcast': {
                const content = msg.msg || msg.content;
                if (!content) return send(client, { type: 'error', message: 'Message vide.' });
                await db.saveMessage({ sender, content, type: 'broadcast' });
                broadcast({
                    type: 'message',
                    action: 'server-broadcast',
                    sender,
                    msg: content,
                    content,
                    timestamp: new Date().toISOString()
                }, client.id);
                send(client, { type: 'ack', action: 'client-broadcast', status: 'ok' });
                return;
            }

            case 'client-send':
            case 'send': {
                const dest = msg.dest || msg.recipient;
                const content = msg.msg || msg.content;
                if (!dest || !content) {
                    return send(client, { type: 'error', message: 'Destinataire et message requis.' });
                }
                const target = findClientByUsername(dest);
                if (!target) {
                    return send(client, { type: 'error', message: `Utilisateur "${dest}" introuvable ou déconnecté.` });
                }
                await db.saveMessage({ sender, recipient: dest, content, type: 'private' });
                send(target, {
                    type: 'private',
                    action: 'server-private',
                    from: sender,
                    sender,
                    dest,
                    msg: content,
                    content,
                    timestamp: new Date().toISOString()
                });
                send(client, { type: 'ack', action: 'client-send', dest, status: 'ok' });
                return;
            }

            case 'client-list':
            case 'client-list-clients':
            case 'list': {
                send(client, {
                    type: 'user-list',
                    action: 'server-list-response',
                    users: getOnlineUsers()
                });
                return;
            }

            case 'client-quit':
            case 'quit': {
                send(client, { type: 'notification', action: 'server-quit', message: 'Déconnexion réussie.' });
                client.socket.end();
                return;
            }

            // 4. Actions de groupes (TD4 complet)
            case 'cgroupe': {
                const groupName = (msg.group || '').trim();
                if (!groupName) return send(client, { type: 'error', message: 'Nom de groupe requis.' });
                if (groups.has(groupName)) {
                    return send(client, { type: 'error', message: `Le groupe "${groupName}" existe déjà.` });
                }
                groups.set(groupName, {
                    owner: sender,
                    members: new Set([sender]),
                    invited: new Set(),
                    banned: new Set(),
                    history: [],
                    states: []
                });
                recordGroupState(groupName, 'group-created', `${sender} a créé le groupe ${groupName}`);
                send(client, {
                    type: 'group',
                    action: 'cgroupe-response',
                    status: 'ok',
                    group: groupName,
                    message: `Groupe "${groupName}" créé avec succès.`
                });
                return;
            }

            case 'join':
            case 'j': {
                const groupName = (msg.group || '').trim();
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                if (g.banned.has(sender)) {
                    return send(client, { type: 'error', message: `Vous êtes banni du groupe "${groupName}".` });
                }
                if (g.members.has(sender)) {
                    return send(client, { type: 'error', message: `Vous êtes déjà membre de "${groupName}".` });
                }
                g.members.add(sender);
                g.invited.delete(sender);
                recordGroupState(groupName, 'member-joined', `${sender} a rejoint le groupe`);
                send(client, {
                    type: 'group',
                    action: 'join-response',
                    status: 'ok',
                    group: groupName,
                    message: `Vous avez rejoint le groupe "${groupName}".`
                });
                notifyGroup(groupName, {
                    type: 'group',
                    action: 'group-notification',
                    group: groupName,
                    message: `${sender} a rejoint le groupe ${groupName}`,
                    timestamp: new Date().toISOString()
                }, sender);
                return;
            }

            case 'gbroadcast': {
                const groupName = (msg.group || '').trim();
                const content = msg.msg || msg.content;
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                if (!g.members.has(sender)) {
                    return send(client, { type: 'error', message: `Vous n'êtes pas membre de "${groupName}".` });
                }
                if (!content) return send(client, { type: 'error', message: 'Message de groupe vide.' });

                const entry = { sender, msg: content, timestamp: new Date().toISOString() };
                g.history.push(entry);
                await db.saveMessage({ sender, group_name: groupName, content, type: 'group' });

                notifyGroup(groupName, {
                    type: 'group',
                    action: 'gbroadcast',
                    group: groupName,
                    sender,
                    msg: content,
                    timestamp: entry.timestamp
                }, sender);
                send(client, { type: 'group', action: 'gbroadcast-response', status: 'ok', group: groupName });
                return;
            }

            case 'members': {
                const groupName = (msg.group || '').trim();
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                send(client, {
                    type: 'group',
                    action: 'members-response',
                    group: groupName,
                    owner: g.owner,
                    members: Array.from(g.members)
                });
                return;
            }

            case 'msgs': {
                const groupName = (msg.group || '').trim();
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                if (!g.members.has(sender)) {
                    return send(client, { type: 'error', message: `Vous n'êtes pas membre de "${groupName}".` });
                }
                send(client, {
                    type: 'group',
                    action: 'msgs-response',
                    group: groupName,
                    messages: g.history
                });
                return;
            }

            case 'groups': {
                const list = Array.from(groups.entries()).map(([name, g]) => ({
                    name,
                    owner: g.owner,
                    membersCount: g.members.size
                }));
                send(client, {
                    type: 'group',
                    action: 'groups-response',
                    groups: list
                });
                return;
            }

            case 'leave': {
                const groupName = (msg.group || '').trim();
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                if (!g.members.has(sender)) {
                    return send(client, { type: 'error', message: `Vous n'êtes pas membre de "${groupName}".` });
                }
                g.members.delete(sender);
                recordGroupState(groupName, 'member-left', `${sender} a quitté le groupe`);
                send(client, {
                    type: 'group',
                    action: 'leave-response',
                    status: 'ok',
                    group: groupName,
                    message: `Vous avez quitté le groupe "${groupName}".`
                });
                notifyGroup(groupName, {
                    type: 'group',
                    action: 'group-notification',
                    group: groupName,
                    message: `${sender} a quitté le groupe ${groupName}`
                });
                return;
            }

            case 'invite': {
                const groupName = (msg.group || '').trim();
                const dest = (msg.dest || '').trim();
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                if (!g.members.has(sender)) {
                    return send(client, { type: 'error', message: `Vous devez être membre de "${groupName}" pour inviter.` });
                }
                g.invited.add(dest);
                recordGroupState(groupName, 'member-invited', `${sender} a invité ${dest}`);
                const target = findClientByUsername(dest);
                if (target) {
                    send(target, {
                        type: 'group',
                        action: 'group-invitation',
                        group: groupName,
                        sender,
                        message: `${sender} vous a invité à rejoindre le groupe "${groupName}"`
                    });
                }
                send(client, {
                    type: 'group',
                    action: 'invite-response',
                    status: 'ok',
                    group: groupName,
                    dest,
                    message: `Invitation envoyée à ${dest} pour le groupe "${groupName}".`
                });
                return;
            }

            case 'kick': {
                const groupName = (msg.group || '').trim();
                const dest = (msg.dest || '').trim();
                const reason = msg.reason || 'Aucune raison fournie';
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                if (g.owner !== sender) {
                    return send(client, { type: 'error', message: `Seul le propriétaire (${g.owner}) peut exclure un membre.` });
                }
                if (!g.members.has(dest)) {
                    return send(client, { type: 'error', message: `${dest} n'est pas membre de "${groupName}".` });
                }
                g.members.delete(dest);
                recordGroupState(groupName, 'member-kicked', `${dest} exclu par ${sender} (${reason})`);
                const target = findClientByUsername(dest);
                if (target) {
                    send(target, {
                        type: 'group',
                        action: 'group-kicked',
                        group: groupName,
                        reason,
                        message: `Vous avez été exclu du groupe "${groupName}" (${reason})`
                    });
                }
                send(client, {
                    type: 'group',
                    action: 'kick-response',
                    status: 'ok',
                    group: groupName,
                    dest,
                    reason
                });
                return;
            }

            case 'ban': {
                const groupName = (msg.group || '').trim();
                const dest = (msg.dest || '').trim();
                const reason = msg.reason || 'Aucune raison fournie';
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                if (g.owner !== sender) {
                    return send(client, { type: 'error', message: `Seul le propriétaire (${g.owner}) peut bannir un membre.` });
                }
                g.members.delete(dest);
                g.banned.add(dest);
                recordGroupState(groupName, 'member-banned', `${dest} banni par ${sender} (${reason})`);
                const target = findClientByUsername(dest);
                if (target) {
                    send(target, {
                        type: 'group',
                        action: 'group-banned',
                        group: groupName,
                        reason,
                        message: `Vous avez été banni définitivement du groupe "${groupName}" (${reason})`
                    });
                }
                send(client, {
                    type: 'group',
                    action: 'ban-response',
                    status: 'ok',
                    group: groupName,
                    dest,
                    reason
                });
                return;
            }

            case 'unban': {
                const groupName = (msg.group || '').trim();
                const dest = (msg.dest || '').trim();
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                if (g.owner !== sender) {
                    return send(client, { type: 'error', message: `Seul le propriétaire (${g.owner}) peut débannir un utilisateur.` });
                }
                g.banned.delete(dest);
                recordGroupState(groupName, 'member-unbanned', `${dest} débanni par ${sender}`);
                send(client, {
                    type: 'group',
                    action: 'unban-response',
                    status: 'ok',
                    group: groupName,
                    dest,
                    message: `${dest} a été débanni du groupe "${groupName}".`
                });
                return;
            }

            case 'states': {
                const groupName = (msg.group || '').trim();
                const g = groups.get(groupName);
                if (!g) return send(client, { type: 'error', message: `Le groupe "${groupName}" n'existe pas.` });
                send(client, {
                    type: 'group',
                    action: 'states-response',
                    group: groupName,
                    states: g.states
                });
                return;
            }

            default:
                send(client, { type: 'error', message: `Action non supportée : ${action}` });
        }
    }

    const server = net.createServer((socket) => {
        const clientId = `${socket.remoteAddress}:${socket.remotePort}`;
        const client = { id: clientId, socket, username: null, sharedKey: null, ecdh: null };
        clients.set(clientId, client);

        let buffer = '';
        socket.on('data', (chunk) => {
            buffer += chunk.toString();
            let newlineIdx;
            while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
                const line = buffer.slice(0, newlineIdx).trim();
                buffer = buffer.slice(newlineIdx + 1);
                if (!line) continue;
                (async () => {
                    try {
                        let msg = JSON.parse(line);
                        if (msg.encrypted && client.sharedKey) {
                            msg = decryptPayload(msg, client.sharedKey);
                        }
                        await handleMessage(client, msg);
                    } catch (err) {
                        debug('Erreur traitement message: %s', err.message);
                        send(client, { type: 'error', message: `Message invalide: ${err.message}` });
                    }
                })();
            }
        });

        socket.on('close', () => {
            if (client.username) {
                const leftUser = client.username;
                clients.delete(clientId);
                broadcast({
                    type: 'notification',
                    action: 'server-notify-leave',
                    event: 'user-left',
                    sender: leftUser,
                    message: `${leftUser} a quitté le chat`,
                    usersOnline: getOnlineUsers()
                });
            } else {
                clients.delete(clientId);
            }
        });

        socket.on('error', (err) => {
            debug('Erreur socket %s: %s', clientId, err.message);
        });
    });

    async function start() {
        await db.init();
        return new Promise((resolve) => {
            server.listen(port, host, () => {
                const addr = server.address();
                debug('Serveur TD5 démarré sur %s:%d', addr.address, addr.port);
                resolve(addr);
            });
        });
    }

    async function stop() {
        clients.forEach((c) => c.socket.destroy());
        clients.clear();
        await new Promise((resolve) => server.close(resolve));
        await db.close();
    }

    return { server, start, stop, db, clients, groups };
}

if (require.main === module) {
    const instance = createTD5Server();
    instance.start().then((addr) => {
        console.log(`Serveur TD5 sécurisé (ECDH + AES-256-CBC + SQLite/bcrypt) lancé sur ${addr.address}:${addr.port}`);
    }).catch((err) => {
        console.error('Impossible de démarrer le serveur TD5:', err);
        process.exit(1);
    });

    process.on('SIGINT', async () => {
        await instance.stop();
        process.exit(0);
    });
}

module.exports = { createTD5Server };
