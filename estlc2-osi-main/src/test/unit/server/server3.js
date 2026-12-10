// src/server/server2.js
const net = require('net');
require('dotenv').config();  // Ajoutez cette ligne en haut

const debug = require('debug')('app:server');
const debugClients = require('debug')('app:clients');
const debugMessages = require('debug')('app:messages');


const HOST = process.env.HOST || '127.0.0.1';


// ... (le reste du code reste inchangé)
const clients = new Map();
const PORT = process.env.PORT || 8080;

const server = net.createServer((socket) => {
    const clientId = `${socket.remoteAddress}:${socket.remotePort}`;
    debug(`Nouvelle connexion: ${clientId}`);
    
    clients.set(clientId, { socket, username: null });

    socket.on('data', (data) => {
        try {
            const msg = JSON.parse(data.toString().trim());
            const client = clients.get(clientId);
            
            if (!client.username && msg.action === 'client-hello') {
                client.username = msg.username || `user_${clientId}`;
                broadcast({ type: 'notification', message: `${client.username} a rejoint` });
            } else if (client.username) {
                if (msg.action === 'client-broadcast') {
                    broadcast({ 
                        type: 'message', 
                        sender: client.username, 
                        content: msg.content 
                    });
                }
            }
        } catch (e) { console.error('Erreur:', e.message); }
    });

    socket.on('end', () => {
        const client = clients.get(clientId);
        if (client?.username) {
            console.log(`${client.username} déconnecté`);
            broadcast({ type: 'notification', message: `${client.username} parti` });
        }
        clients.delete(clientId);
    });
});

function broadcast(msg, excludeId = null) {
    const data = JSON.stringify(msg) + '\n';
    clients.forEach((client, id) => {
        if (id !== excludeId && client.username) {
            client.socket.write(data);
        }
    });
}

server.listen(PORT, '127.0.0.1', () => {
    console.log(`Serveur sur port ${PORT}`);
});

process.on('SIGINT', () => {
    console.log('\nArrêt...');
    server.close(() => process.exit(0));
});