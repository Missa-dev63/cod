// En haut du fichier, après les autres require
const net = require('net');
const readline = require('readline');
require('dotenv').config();
const yargs = require('yargs/yargs');
const { hideBin } = require('yargs/helpers');
const debug = require('debug')('app:client');
const debugMessages = require('debug')('app:messages');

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
    console.log(`Connecté à ${HOST}:${PORT} en tant que ${username}`);
    debug('Paramètres de connexion:', { HOST, PORT, username });
    
    const helloMsg = { 
        action: 'client-hello', 
        username 
    };
    debug('Envoi du message hello: %o', helloMsg);
    client.write(JSON.stringify(helloMsg) + '\n');
    
    rl.prompt();
});

client.on('data', (data) => {
    try {
        const msg = JSON.parse(data.toString().trim());
        const time = new Date().toLocaleTimeString();
        
        switch (msg.type) {
            case 'notification':
                console.log(`[${time}] ${msg.message}`);
                break;
                
            case 'private':
                console.log(`[${time}] [PRIVE] ${msg.sender} vous dit: ${msg.content}`);
                break;
                
            case 'message':
                console.log(`[${time}] ${msg.sender}: ${msg.content}`);
                break;
                
            case 'user-list':
                console.log('\n=== Utilisateurs connectés ===');
                msg.users.forEach(user => console.log(`- ${user}`));
                console.log('=============================\n');
                break;
                
            case 'error':
                console.error(`[${time}] Erreur: ${msg.message}`);
                break;
                
            default:
                debug('Message reçu non géré: %o', msg);
        }
    } catch (e) {
        debug('Erreur de parsing: %s', e.message);
    }
    rl.prompt();
});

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

    // Liste des utilisateurs
    if (input === 'ls' || input === 'ls;') {
        const listMsg = {
            action: 'client-list',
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
                action: 'client-send',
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
        action: 'client-broadcast',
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