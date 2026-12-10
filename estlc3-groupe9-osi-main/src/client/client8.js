// src/client/client7.js
const net = require('net');
const readline = require('readline');
require('dotenv').config();
const yargs = require('yargs/yargs');
const { hideBin } = require('yargs/helpers');
const debug = require('debug')('app:client');
const debugMessages = require('debug')('app:messages');

const { MESSAGE_TYPES, NOTIFICATION_EVENTS, CLIENT_ACTIONS } = require('../shared/constants');
const messageBuilder = require('../shared/messageBuilder');
const commands = require('../shared/commands');

// Configuration de yargs
const argv = yargs(hideBin(process.argv))
    .option('name', {
        alias: 'n',
        type: 'string',
        description: 'Votre nom d\'utilisateur',
        default: process.env.CLIENT_NAME || 'Anonyme'
    })
    .option('host', {
        alias: 'h',
        type: 'string',
        description: 'Adresse du serveur',
        default: process.env.HOST || '127.0.0.1'
    })
    .option('port', {
        alias: 'p',
        type: 'number',
        description: 'Port du serveur',
        default: parseInt(process.env.PORT) || 8080
    })
    .option('debug', {
        alias: 'd',
        type: 'string',
        description: 'Niveau de debug',
        default: process.env.DEBUG || 'app:*'
    })
    .help()
    .argv;

// Configuration du debug
if (argv.debug) {
    process.env.DEBUG = argv.debug;
}

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '> '
});

const client = new net.Socket();
const { host: HOST, port: PORT, name: username } = argv;

client.connect(PORT, HOST, () => {
    console.log(`\n=== Connecté à ${HOST}:${PORT} en tant que ${username} ===`);
    debug('Paramètres de connexion:', { HOST, PORT, username });
    
    const helloMsg = { 
        action: CLIENT_ACTIONS.HELLO, 
        username 
    };
    debug('Envoi du message hello: %o', helloMsg);
    client.write(JSON.stringify(helloMsg) + '\n');
    
    rl.prompt();
});

client.on('data', (data) => {
    try {
        const messages = data.toString().split('\n').filter(Boolean);
        messages.forEach(msgStr => {
            try {
                const msg = JSON.parse(msgStr);
                const time = new Date().toLocaleTimeString();
                
                switch (msg.type) {
                    case MESSAGE_TYPES.NOTIFICATION:
                        handleNotification(msg, time);
                        break;
                        
                    case MESSAGE_TYPES.PRIVATE:
                        console.log(`\n[${time}] [PRIVÉ] ${msg.from} vous dit: ${msg.content}\n`);
                        break;
                        
                    case MESSAGE_TYPES.MESSAGE:
                        console.log(`[${time}] ${msg.sender}: ${msg.content}`);
                        break;
                        
                    case MESSAGE_TYPES.USER_LIST:
                        console.log('\n=== Utilisateurs connectés ===');
                        if (msg.users && msg.users.length > 0) {
                            msg.users.forEach(user => console.log(`- ${user}`));
                        } else {
                            console.log('Aucun autre utilisateur connecté');
                        }
                        console.log('=============================\n');
                        break;
                        
                    case MESSAGE_TYPES.ERROR:
                        console.error(`\n[${time}] [ERREUR] ${msg.message}\n`);
                        break;
                        
                    default:
                        debug('Message reçu non géré: %o', msg);
                }
                rl.prompt();
            } catch (e) {
                debug('Erreur de parsing du message: %s', e.message);
            }
        });
    } catch (e) {
        debug('Erreur de traitement: %s', e.message);
        rl.prompt();
    }
});

function handleNotification(msg, time) {
    switch (msg.event) {
        case NOTIFICATION_EVENTS.WELCOME:
            console.log(`\n=== ${msg.message} ===\n`);
            if (msg.usersOnline && msg.usersOnline.length > 0) {
                console.log('Utilisateurs en ligne:');
                msg.usersOnline.forEach(user => console.log(`- ${user}`));
                console.log('');
            }
            break;
            
        case NOTIFICATION_EVENTS.USER_JOINED:
            console.log(`\n[${time}] [SYSTÈME] ${msg.message}`);
            if (msg.usersOnline) {
                console.log(`(${msg.usersOnline.length} utilisateur(s) en ligne)`);
            }
            break;
            
        case NOTIFICATION_EVENTS.USER_LEFT:
            console.log(`\n[${time}] [SYSTÈME] ${msg.message}`);
            if (msg.usersOnline) {
                console.log(`(${msg.usersOnline.length} utilisateur(s) en ligne)`);
            }
            break;
            
        default:
            console.log(`[${time}] [SYSTÈME] ${msg.message}`);
    }
}

rl.on('line', (input) => {
    input = input.trim();
    if (!input) {
        rl.prompt();
        return;
    }

    // Commande de sortie
    if (input === 'q' || input === 'q;') {
        debug('Déconnexion demandée');
        client.end();
        rl.close();
        return;
    }

    // Gestion des commandes
    if (input.startsWith('/')) {
        const message = {
            type: 'command',
            content: input,
            timestamp: new Date().toISOString()
        };
        client.write(JSON.stringify(message) + '\n');
        rl.prompt();
        return;
    }

    // Liste des utilisateurs
    if (input === 'ls' || input === 'ls;') {
        const listMsg = {
            action: CLIENT_ACTIONS.LIST,
            timestamp: new Date().toISOString()
        };
        client.write(JSON.stringify(listMsg) + '\n');
        rl.prompt();
        return;
    }

    // Message privé (format: s;destinataire;message)
    if (input.startsWith('s;')) {
        const parts = input.split(';').map(p => p.trim()).filter(p => p);
        if (parts.length >= 3) {
            const [_, recipient, ...messageParts] = parts;
            const message = messageParts.join(';');
            
            const privateMsg = {
                action: CLIENT_ACTIONS.SEND,
                recipient,
                content: message,
                timestamp: new Date().toISOString()
            };
            debug('Envoi message privé: %o', privateMsg);
            client.write(JSON.stringify(privateMsg) + '\n');
        } else {
            console.log('Format incorrect. Utilisez: s;destinataire;message');
        }
        rl.prompt();
        return;
    }

    // Message broadcast (par défaut ou avec préfixe b;)
    let messageContent = input;
    if (input.startsWith('b;')) {
        messageContent = input.substring(2).trim();
    }

    const message = {
        action: CLIENT_ACTIONS.BROADCAST,
        content: messageContent,
        timestamp: new Date().toISOString()
    };
    debug('Envoi message: %o', message);
    client.write(JSON.stringify(message) + '\n');
    rl.prompt();
});

rl.on('close', () => {
    debug('Fermeture de l\'interface de lecture');
    client.end();
});

client.on('close', () => {
    debug('Déconnecté du serveur');
    process.exit(0);
});

client.on('error', (error) => {
    debug('Erreur de connexion: %s', error.message);
    process.exit(1);
});

// Gestion de Ctrl+C
process.on('SIGINT', () => {
    console.log('\nDéconnexion...');
    client.end();
    rl.close();
});