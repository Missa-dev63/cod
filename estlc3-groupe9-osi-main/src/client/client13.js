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

    handleInput(input) {
        if (!input || input.trim() === '') return;

        const trimmedInput = input.trim();
        const args = trimmedInput.split(';');
        const command = args[0].toLowerCase();

        // Commande de création de groupe
        if (command === 'cg' && args[1]) {
            const groupName = args[1].trim();
            if (groupName) {
                this.createGroup(groupName);
                return;
            }
        }

        // Commande pour rejoindre un groupe
        if (command === 'j' && args[1]) {
            const groupName = args[1].trim();
            if (groupName) {
                this.joinGroup(groupName);
                return;
            }
        }

        // Commande de diffusion de groupe
        if (command === 'bg' && args[1] && args[2]) {
            const groupName = args[1].trim();
            const message = args.slice(2).join(';').trim();
            if (groupName && message) {
                this.broadcastGroup(groupName, message);
                return;
            }
        }

        // Commandes existantes
        if (trimmedInput === 'q' || trimmedInput === 'q;') {
            this.quit();
            return;
        }

        // Commande pour lister les utilisateurs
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

                case 'notification':
                    this.ui.addSystemMessage(`[Groupe ${msg.group}] ${msg.message}`);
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