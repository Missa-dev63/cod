// src/client/client2.js
const net = require('net');
const readline = require('readline');
require('dotenv').config();
const yargs = require('yargs/yargs');
const { hideBin } = require('yargs/helpers');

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
const debug = require('debug')('app:client');
const debugMessages = require('debug')('app:messages');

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
        debugMessages('Message reçu: %o', msg);
        
        const time = new Date().toLocaleTimeString();
        if (msg.type === 'notification') {
            console.log(`[${time}] ${msg.message}`);
        } else {
            console.log(`[${time}] ${msg.sender || 'Serveur'}: ${msg.content || msg.message}`);
        }
    } catch (e) {
        debug('Erreur de parsing: %s', e.message);
    }
    rl.prompt();
});

rl.on('line', (input) => {
    if (input === 'q') {
        debug('Déconnexion demandée');
        client.end();
        rl.close();
        return;
    }

    if (input.trim()) {
        const message = { 
            action: 'client-broadcast', 
            content: input 
        };
        debug('Envoi du message: %o', message);
        client.write(JSON.stringify(message) + '\n');
    }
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