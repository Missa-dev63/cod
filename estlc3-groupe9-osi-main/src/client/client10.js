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

    handleInput(input) {
        if (!input || input.trim() === '') return;

        if (input === 'q' || input === 'q;') {
            this.quit();
            return;
        }

        if (input === 'ls' || input === '/users') {
            this.client.write(JSON.stringify({
                action: CLIENT_ACTIONS.LIST,
                timestamp: new Date().toISOString()
            }) + '\n');
            return;
        }

        if (input.startsWith('/msg ')) {
            const parts = input.split(' ');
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
            timestamp: new Date().toISOString()
        }) + '\n');
    }

    handleServerMessage(msg) {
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
        this.ui.destroy();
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