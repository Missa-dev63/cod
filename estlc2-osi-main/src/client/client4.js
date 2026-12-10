// src/client/client2.js
const net = require('net');
const readline = require('readline');
require('dotenv').config();

const debug = require('debug')('app:client');
const debugMessages = require('debug')('app:messages');

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: '> '
});

const client = new net.Socket();
const PORT = process.env.PORT || 8080;
const HOST = process.env.HOST || '127.0.0.1';
const username = process.argv[2] || process.env.CLIENT_NAME || 'Anonyme';

client.connect(PORT, HOST, () => {
    debug('Connecté à %s:%s', HOST, PORT);
    console.log('Connecté! Envoyez des messages (ou "q" pour quitter)');
    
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