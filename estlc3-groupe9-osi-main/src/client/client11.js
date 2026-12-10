const net = require('net');
const { argv } = require('yargs');
const debug = require('debug')('client');
const { MESSAGE_TYPES, CLIENT_ACTIONS } = require('../shared/constants');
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

    // Méthode pour créer un groupe
    createGroup(groupName) {
       
        
        if (!groupName || groupName.trim() === '') {
            this.ui.addSystemMessage('Erreur: Le nom du groupe ne peut pas être vide');
            return;
        }
        
        const message = {
            sender: this.username,
            type: 'group',
            group: groupName,
            action: 'cgroupe',
            timestamp: new Date().toISOString()
        };
        
        this.client.write(JSON.stringify(message) + '\n');
        this.ui.addSystemMessage(`Création du groupe ${groupName} en cours...`);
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

        // Commande pour envoyer un message privé
        if (trimmedInput.startsWith('/msg ')) {
            const parts = trimmedInput.split(' ');
            if (parts.length >= 3) {
                const recipient = parts[1];
                const message = parts.slice(2).join(' ');
                this.client.write(JSON.stringify({
                    action: CLIENT_ACTIONS.SEND,
                    recipient: recipient,
                    content: message,
                    timestamp: new Date().toISOString()
                }) + '\n');
                this.ui.addMessage(`[À ${recipient}]`, message);
            } else {
                this.ui.addSystemMessage('Usage: /msg destinataire message');
            }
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
        if (msg.action) {
            switch (msg.action) {
                case 'cgroupe':
                    if (msg.error) {
                        this.ui.addSystemMessage(`Erreur: ${msg.message}`);
                    } else {
                        this.groups.add(msg.group);
                        this.ui.addSystemMessage(`✅ Groupe créé: ${msg.group}`);
                        if (this.ui.updateGroupsList) {
                            this.ui.updateGroupsList(Array.from(this.groups));
                        }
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
    
    // Gestion de la fermeture propre
    process.on('SIGINT', () => {
        client.quit();
    });

} catch (error) {
    console.error('Erreur lors du démarrage du client:', error);
    process.exit(1);
}