// src/shared/commands.js
const { MESSAGE_TYPES } = require('./constants');

module.exports = {
    parseCommand: function(input) {
        if (!input.startsWith('/')) return null;
        
        const parts = input.slice(1).split(' ');
        const command = parts[0].toLowerCase();
        const args = parts.slice(1);

        return { command, args };
    },

    handleCommand: function(input, socket, clients, currentUser) {
        const parsed = this.parseCommand(input);
        if (!parsed) return false;

        const { command, args } = parsed;

        switch (command) {
            case 'users':
                const userList = Array.from(clients.values())
                    .filter(c => c.username)
                    .map(c => c.username);
                socket.write(JSON.stringify({
                    type: MESSAGE_TYPES.USER_LIST,
                    users: userList
                }) + '\n');
                return true;

            case 'msg':
                if (args.length < 2) {
                    socket.write(JSON.stringify({
                        type: MESSAGE_TYPES.ERROR,
                        message: 'Usage: /msg destinataire message'
                    }) + '\n');
                    return true;
                }
                const recipient = args[0];
                const message = args.slice(1).join(' ');
                
                // Trouver le destinataire
                const targetClient = Array.from(clients.values())
                    .find(c => c.username === recipient);
                
                if (targetClient) {
                    targetClient.socket.write(JSON.stringify({
                        type: MESSAGE_TYPES.PRIVATE,
                        from: currentUser,
                        content: message,
                        timestamp: new Date().toISOString()
                    }) + '\n');
                    
                    // Confirmation à l'expéditeur
                    socket.write(JSON.stringify({
                        type: MESSAGE_TYPES.NOTIFICATION,
                        message: `Message envoyé à ${recipient}`
                    }) + '\n');
                } else {
                    socket.write(JSON.stringify({
                        type: MESSAGE_TYPES.ERROR,
                        message: `Utilisateur ${recipient} non trouvé ou non connecté`
                    }) + '\n');
                }
                return true;

            default:
                socket.write(JSON.stringify({
                    type: MESSAGE_TYPES.ERROR,
                    message: `Commande inconnue: ${command}`
                }) + '\n');
                return true;
        }
    }
};