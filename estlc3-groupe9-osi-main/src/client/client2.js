const net = require('net');
const { argv } = require('yargs');
const debug = require('debug')('client');
const { MESSAGE_TYPES, CLIENT_ACTIONS, GROUP_ACTIONS } = require('../shared/constants');
const ChatUI = require('./gui');

// Configuration
const HOST = argv.host || '127.0.0.1';
const PORT = argv.port || 8080;
const USERNAME = argv.name || `user_${Math.floor(Math.random() * 1000)}`;

class ChatClient {
    constructor() {
        this.username = USERNAME;
        this.groups = new Set();
        this.authenticated = false;
        this.initializeClient();
        this.ui = new ChatUI(this);
    }

    initializeClient() {
        this.client = net.createConnection({ host: HOST, port: PORT }, () => {
            debug(`Connecté au serveur ${HOST}:${PORT}`);
            this.sendHello();
        });

        this.client.on('data', (data) => {
            const messages = data.toString().split('\n').filter(m => m.trim() !== '');
            messages.forEach(message => {
                try {
                    const msg = JSON.parse(message);
                    this.handleServerMessage(msg);
                } catch (e) {
                    console.error('Erreur de parsing du message:', e);
                }
            });
        });

        this.client.on('error', (err) => {
            this.ui.addSystemMessage(`Erreur de connexion: ${err.message}`);
        });

        this.client.on('close', () => {
            this.ui.addSystemMessage('Déconnecté du serveur');
            process.exit();
        });
    }

    sendHello() {
        this.client.write(JSON.stringify({
            action: CLIENT_ACTIONS.HELLO,
            username: this.username,
            timestamp: new Date().toISOString()
        }) + '\n');
    }

    createGroup(groupName) {
        if (!groupName || groupName.trim() === '') {
            this.ui.addSystemMessage('Erreur: Le nom du groupe ne peut pas être vide');
            return;
        }
        
        const message = {
            type: 'group',
            action: GROUP_ACTIONS.CREATE,
            group: groupName,
            sender: this.username,
            timestamp: new Date().toISOString()
        };
        
        this.client.write(JSON.stringify(message) + '\n');
        this.ui.addSystemMessage(`Création du groupe ${groupName} en cours...`);
    }

    joinGroup(groupName) {
        if (!groupName || groupName.trim() === '') {
            this.ui.addSystemMessage('Erreur: Le nom du groupe ne peut pas être vide');
            return;
        }
        
        const message = {
            type: 'group',
            action: GROUP_ACTIONS.JOIN,
            group: groupName,
            sender: this.username,
            timestamp: new Date().toISOString()
        };
        
        this.client.write(JSON.stringify(message) + '\n');
        this.ui.addSystemMessage(`Tentative de rejoindre le groupe ${groupName}...`);
    }

    broadcastGroup(groupName, content) {
        if (!groupName || !content) {
            this.ui.addSystemMessage('Erreur: Nom du groupe et message requis');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.BROADCAST,
            group: groupName,
            sender: this.username,
            msg: content,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    listGroupMembers(groupName) {
        if (!groupName) {
            this.ui.addSystemMessage('Erreur: Nom de groupe manquant');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.MEMBERS,
            group: groupName,
            sender: this.username,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    listGroupMessages(groupName) {
        if (!groupName) {
            this.ui.addSystemMessage('Erreur: Nom de groupe manquant');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.MESSAGES,
            group: groupName,
            sender: this.username,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    leaveGroup(groupName) {
        if (!groupName) {
            this.ui.addSystemMessage('Erreur: Nom de groupe manquant');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.LEAVE,
            group: groupName,
            sender: this.username,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    inviteToGroup(groupName, username) {
        if (!groupName || !username) {
            this.ui.addSystemMessage('Erreur: Nom de groupe et utilisateur requis');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.INVITE,
            group: groupName,
            dest: username,
            sender: this.username,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    kickFromGroup(groupName, username, reason = '') {
        if (!groupName || !username) {
            this.ui.addSystemMessage('Erreur: Nom de groupe et utilisateur requis');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.KICK,
            group: groupName,
            dest: username,
            reason: reason,
            sender: this.username,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    banFromGroup(groupName, username, reason = '') {
        if (!groupName || !username) {
            this.ui.addSystemMessage('Erreur: Nom de groupe et utilisateur requis');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.BAN,
            group: groupName,
            dest: username,
            reason: reason,
            sender: this.username,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    unbanFromGroup(groupName, username) {
        if (!groupName || !username) {
            this.ui.addSystemMessage('Erreur: Nom de groupe et utilisateur requis');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.UNBAN,
            group: groupName,
            dest: username,
            sender: this.username,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    listGroupStates(groupName) {
        if (!groupName) {
            this.ui.addSystemMessage('Erreur: Nom de groupe manquant');
            return;
        }

        const message = {
            type: 'group',
            action: GROUP_ACTIONS.STATES,
            group: groupName,
            sender: this.username,
            timestamp: new Date().toISOString()
        };

        this.client.write(JSON.stringify(message) + '\n');
    }

    handleInput(input) {
        if (!input || input.trim() === '') return;

        const trimmedInput = input.trim();
        const args = trimmedInput.split(';');
        const command = args[0].toLowerCase();

        // Gestion des commandes de groupe
        if (command === 'cg' && args[1]) {
            const groupName = args[1].trim();
            this.createGroup(groupName);
            return;
        }

        if (command === 'j' && args[1]) {
            const groupName = args[1].trim();
            this.joinGroup(groupName);
            return;
        }

        if (command === 'bg' && args[1] && args[2]) {
            const groupName = args[1].trim();
            const message = args.slice(2).join(';').trim();
            this.broadcastGroup(groupName, message);
            return;
        }

        if (command === 'members' && args[1]) {
            const groupName = args[1].trim();
            this.listGroupMembers(groupName);
            return;
        }

        if (command === 'messages' && args[1]) {
            const groupName = args[1].trim();
            this.listGroupMessages(groupName);
            return;
        }

        if (command === 'leave' && args[1]) {
            const groupName = args[1].trim();
            this.leaveGroup(groupName);
            return;
        }

        if (command === 'invite' && args[1] && args[2]) {
            const groupName = args[1].trim();
            const username = args[2].trim();
            this.inviteToGroup(groupName, username);
            return;
        }

        if (command === 'kick' && args[1] && args[2]) {
            const groupName = args[1].trim();
            const username = args[2].trim();
            const reason = args[3] || '';
            this.kickFromGroup(groupName, username, reason);
            return;
        }

        if (command === 'ban' && args[1] && args[2]) {
            const groupName = args[1].trim();
            const username = args[2].trim();
            const reason = args[3] || '';
            this.banFromGroup(groupName, username, reason);
            return;
        }

        if (command === 'unban' && args[1] && args[2]) {
            const groupName = args[1].trim();
            const username = args[2].trim();
            this.unbanFromGroup(groupName, username);
            return;
        }

        if (command === 'states' && args[1]) {
            const groupName = args[1].trim();
            this.listGroupStates(groupName);
            return;
        }

        // Commandes système
        if (trimmedInput === 'q' || trimmedInput === 'q;') {
            this.quit();
            return;
        }

        if (trimmedInput === 'ls' || trimmedInput === '/users') {
            this.client.write(JSON.stringify({
                action: CLIENT_ACTIONS.LIST,
                timestamp: new Date().toISOString()
            }) + '\n');
            return;
        }

        // Message normal
        this.client.write(JSON.stringify({
            action: CLIENT_ACTIONS.BROADCAST,
            content: input,
            sender: this.username,
            timestamp: new Date().toISOString()
        }) + '\n');
    }

    handleServerMessage(msg) {
        // Mise à jour de l'état d'authentification
        if (msg.type === MESSAGE_TYPES.NOTIFICATION && msg.event === 'welcome') {
            this.authenticated = true;
            this.ui.addSystemMessage(`Connecté en tant que ${this.username}`);
        }

        // Gestion des réponses de groupe
        if (msg.type === 'group') {
            switch (msg.action) {
                case GROUP_ACTIONS.CREATE:
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        this.groups.add(msg.group);
                        this.ui.addSystemMessage(`✅ ${msg.message}`);
                        if (this.ui.updateGroupsList) {
                            this.ui.updateGroupsList(Array.from(this.groups));
                        }
                    }
                    return;

                case GROUP_ACTIONS.JOIN:
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        this.groups.add(msg.group);
                        this.ui.addSystemMessage(`✅ ${msg.message}`);
                        if (this.ui.updateGroupsList) {
                            this.ui.updateGroupsList(Array.from(this.groups));
                        }
                    }
                    return;

                case GROUP_ACTIONS.BROADCAST:
                    if (msg.sender !== this.username) {
                        this.ui.addMessage(`[Groupe ${msg.group}] ${msg.sender}`, msg.msg);
                    }
                    return;

                case GROUP_ACTIONS.MEMBERS:
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        const membersList = msg.members.join('\n- ');
                        this.ui.addSystemMessage(`Membres du groupe ${msg.group}:\n- ${membersList}`);
                    }
                    return;

                case GROUP_ACTIONS.MESSAGES:
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        const messages = msg.history.map(m => 
                            `[${new Date(m.timestamp).toLocaleString()}] ${m.sender}: ${m.content}`
                        ).join('\n');
                        this.ui.addSystemMessage(`Historique de ${msg.group}:\n${messages}`);
                    }
                    return;

                case GROUP_ACTIONS.LEAVE:
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        this.groups.delete(msg.group);
                        this.ui.addSystemMessage(`✅ ${msg.message}`);
                        if (this.ui.updateGroupsList) {
                            this.ui.updateGroupsList(Array.from(this.groups));
                        }
                    }
                    return;

                case GROUP_ACTIONS.INVITE:
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        this.ui.addSystemMessage(`✅ ${msg.message}`);
                    }
                    return;

                case GROUP_ACTIONS.KICK:
                case GROUP_ACTIONS.BAN:
                case GROUP_ACTIONS.UNBAN:
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        this.ui.addSystemMessage(`✅ ${msg.message}`);
                    }
                    return;

                case GROUP_ACTIONS.STATES:
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        const states = msg.states.map(s => 
                            `[${new Date(s.timestamp).toLocaleString()}] ${s.event}: ${s.details}`
                        ).join('\n');
                        this.ui.addSystemMessage(`Historique des états de ${msg.group}:\n${states}`);
                    }
                    return;

                case 'notification':
                    this.ui.addSystemMessage(`[Groupe ${msg.group}] ${msg.message}`);
                    return;

                case 'invitation':
                    this.ui.addSystemMessage(`📨 ${msg.message}`);
                    this.ui.addSystemMessage(`Pour rejoindre le groupe, tapez: j;${msg.group}`);
                    return;

                case 'kicked':
                case 'banned':
                    this.groups.delete(msg.group);
                    this.ui.addSystemMessage(`❌ ${msg.message}`);
                    if (this.ui.updateGroupsList) {
                        this.ui.updateGroupsList(Array.from(this.groups));
                    }
                    return;
            }
        }

        // Gestion des messages existants
        switch (msg.type) {
            case MESSAGE_TYPES.NOTIFICATION:
                this.ui.addSystemMessage(msg.message);
                if (msg.usersOnline) {
                    this.ui.updateUserList(msg.usersOnline);
                }
                break;
            case MESSAGE_TYPES.MESSAGE:
                this.ui.addMessage(msg.sender, msg.content);
                break;
            case MESSAGE_TYPES.PRIVATE:
                this.ui.addMessage(`[PRIVÉ] ${msg.from}`, msg.content);
                break;
            case MESSAGE_TYPES.USER_LIST:
                this.ui.updateUserList(msg.users);
                break;
            case MESSAGE_TYPES.ERROR:
                this.ui.addSystemMessage(`ERREUR: ${msg.message}`);
                break;
            default:
                this.ui.addSystemMessage(`Message inconnu: ${JSON.stringify(msg)}`);
        }
    }

    quit() {
        this.client.write(JSON.stringify({
            action: CLIENT_ACTIONS.QUIT,
            timestamp: new Date().toISOString()
        }) + '\n');
        this.client.end();
        if (this.ui.destroy) {
            this.ui.destroy();
        }
        process.exit();
    }
}

// Démarrer le client
try {
    const client = new ChatClient();
    
    process.on('SIGINT', () => {
        client.quit();
    });

} catch (error) {
    console.error('Erreur lors du démarrage du client:', error);
    process.exit(1);
}