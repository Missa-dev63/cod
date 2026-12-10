
const net = require('net');
const readline = require('readline');
require('dotenv').config();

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
    console.log('Connecté! Envoyez des messages (ou "q" pour quitter)');
    client.write(JSON.stringify({ 
        action: 'client-hello', 
        username 
    }) + '\n');
    rl.prompt();
});

client.on('data', (data) => {
    try {
        const msg = JSON.parse(data.toString().trim());
        const time = new Date().toLocaleTimeString();
        console.log(`[${time}] ${msg.sender ? msg.sender + ': ' : ''}${msg.message || msg.content}`);
    } catch (e) {
        console.error('Erreur de message:', e.message);
    }
    rl.prompt();
});

rl.on('line', (input) => {
    if (input === 'q') {
        client.end();
        rl.close();
        return;
    }

    if (input.trim()) {
        client.write(JSON.stringify({ 
            action: 'client-broadcast', 
            content: input 
        }) + '\n');
    }
    rl.prompt();
});

rl.on('close', () => {
    console.log('Déconnexion...');
    client.end();
});

client.on('close', () => {
    console.log('Déconnecté du serveur');
    process.exit(0);
});

client.on('error', (error) => {
    console.error('Erreur de connexion:', error.message);
    process.exit(1);
});