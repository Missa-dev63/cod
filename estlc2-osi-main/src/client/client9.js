// src/client/client2.js
const net = require('net');
const debug = require('debug')('app:client');
const chalk = require('chalk');
const inquirer = require('inquirer');
const { MESSAGE_TYPES, CLIENT_ACTIONS } = require('../shared/constants');

// Configuration de yargs
const yargs = require('yargs/yargs');
const { hideBin } = require('yargs/helpers');
const argv = yargs(hideBin(process.argv))
    .option('name', {
        alias: 'n',
        type: 'string',
        description: 'Votre nom d\'utilisateur',
        default: 'Anonyme'
    })
    .option('host', {
        alias: 'h',
        type: 'string',
        description: 'Adresse du serveur',
        default: '127.0.0.1'
    })
    .option('port', {
        alias: 'p',
        type: 'number',
        description: 'Port du serveur',
        default: 8080
    })
    .help()
    .argv;

class ChatUI {
    constructor() {
        this.username = argv.name;
    }

    displayWelcome() {
        console.clear();
        console.log(chalk.green.bold('\n=== Bienvenue sur le chat OSI ===\n'));
        console.log(chalk.blue(`Connecté en tant que: ${this.username}`));
        console.log(chalk.yellow('\nCommandes disponibles:'));
        console.log('- Tapez votre message pour envoyer à tous');
        console.log('- Utilisez /msg destinataire message pour envoyer un message privé');
        console.log('- Tapez /users pour voir la liste des utilisateurs');
        console.log('- Tapez q ou q; pour quitter\n');
    }

    async getInput() {
        const { message } = await inquirer.prompt([{
            type: 'input',
            name: 'message',
            message: '>',
            prefix: ''
        }]);
        return message;
    }

    displayMessage(message) {
        const timestamp = new Date().toLocaleTimeString();
        
        switch (message.type) {
            case MESSAGE_TYPES.NOTIFICATION:
                console.log(chalk.yellow(`\n[${timestamp}] [SYSTÈME] ${message.message}`));
                if (message.usersOnline && message.usersOnline.length > 0) {
                    console.log('Utilisateurs en ligne:');
                    message.usersOnline.forEach(user => console.log(`- ${user}`));
                    console.log('');
                }
                break;
                
            case MESSAGE_TYPES.PRIVATE:
                console.log(chalk.magenta(`\n[${timestamp}] [PRIVÉ] ${message.from} vous dit: ${message.content}\n`));
                break;
                
            case MESSAGE_TYPES.MESSAGE:
                console.log(chalk.blue(`[${timestamp}] ${message.sender}: ${message.content}`));
                break;
                
            case MESSAGE_TYPES.USER_LIST:
                console.log(chalk.green('\n=== Utilisateurs connectés ==='));
                if (message.users && message.users.length > 0) {
                    message.users.forEach(user => console.log(`- ${user}`));
                } else {
                    console.log('Aucun autre utilisateur connecté');
                }
                console.log('=============================\n');
                break;
                
            case MESSAGE_TYPES.ERROR:
                console.error(chalk.red(`\n[${timestamp}] [ERREUR] ${message.message}\n`));
                break;
                
            default:
                debug('Message reçu non géré:', message);
        }
    }

    displayError(error) {
        console.error(chalk.red(`\n[ERREUR] ${error}\n`));
    }
}

// Création de l'interface utilisateur
const ui = new ChatUI();

// Configuration du client
const client = new net.Socket();
const { host: HOST, port: PORT, name: username } = argv;

// Connexion au serveur
client.connect(PORT, HOST, () => {
    debug('Connecté au serveur %s:%d', HOST, PORT);
    
    // Envoyer le message de connexion
    const connectMsg = {
        action: CLIENT_ACTIONS.HELLO,
        username,
        timestamp: new Date().toISOString()
    };
    client.write(JSON.stringify(connectMsg) + '\n');
    
    // Afficher l'interface
    ui.displayWelcome();
    
    // Démarrer la boucle de saisie
    startInputLoop().catch(err => {
        ui.displayError(err.message);
        process.exit(1);
    });
});

// Gestion des données reçues
client.on('data', (data) => {
    try {
        const messages = data.toString().split('\n').filter(Boolean);
        messages.forEach(msgStr => {
            try {
                const msg = JSON.parse(msgStr);
                ui.displayMessage(msg);
            } catch (e) {
                debug('Erreur de parsing du message: %s', e.message);
            }
        });
    } catch (e) {
        ui.displayError('Erreur de traitement des données reçues');
        debug('Erreur:', e);
    }
});

// Gestion des erreurs
client.on('error', (err) => {
    ui.displayError(`Erreur de connexion: ${err.message}`);
    process.exit(1);
});

// Gestion de la déconnexion
client.on('close', () => {
    console.log(chalk.yellow('\nDéconnecté du serveur'));
    process.exit(0);
});

// Boucle de saisie utilisateur
async function startInputLoop() {
    while (true) {
        try {
            const input = await ui.getInput();
            
            // Commande de sortie
            if (input === 'q' || input === 'q;') {
                client.end();
                break;
            }

            // Gestion des commandes
            if (input.startsWith('/')) {
                const command = input.slice(1).split(' ')[0].toLowerCase();
                const args = input.split(' ').slice(1);
                
                if (command === 'users') {
                    const listMsg = {
                        action: CLIENT_ACTIONS.LIST,
                        timestamp: new Date().toISOString()
                    };
                    client.write(JSON.stringify(listMsg) + '\n');
                } 
                else if (command === 'msg' && args.length >= 2) {
                    const recipient = args[0];
                    const message = args.slice(1).join(' ');
                    
                    const privateMsg = {
                        action: CLIENT_ACTIONS.SEND,
                        recipient: recipient,
                        content: message,
                        timestamp: new Date().toISOString()
                    };
                    client.write(JSON.stringify(privateMsg) + '\n');
                    console.log(chalk.gray(`Message privé envoyé à ${recipient}`));
                }
                else {
                    ui.displayError('Commande inconnue ou syntaxe incorrecte');
                    console.log(chalk.yellow('Commandes disponibles:'));
                    console.log('/users - Afficher la liste des utilisateurs');
                    console.log('/msg destinataire message - Envoyer un message privé');
                }
                continue;
            }

            // Message privé (format: s;destinataire;message)
            if (input.startsWith('s;')) {
                const parts = input.split(';').map(p => p.trim()).filter(p => p);
                if (parts.length >= 3) {
                    const [_, recipient, ...messageParts] = parts;
                    const privateMsg = {
                        action: CLIENT_ACTIONS.SEND,
                        recipient,
                        content: messageParts.join(';'),
                        timestamp: new Date().toISOString()
                    };
                    client.write(JSON.stringify(privateMsg) + '\n');
                    console.log(chalk.gray(`Message privé envoyé à ${recipient}`));
                } else {
                    ui.displayError('Format incorrect. Utilisez: s;destinataire;message');
                }
                continue;
            }

            // Liste des utilisateurs (commande alternative)
            if (input === 'ls' || input === 'ls;') {
                const listMsg = {
                    action: CLIENT_ACTIONS.LIST,
                    timestamp: new Date().toISOString()
                };
                client.write(JSON.stringify(listMsg) + '\n');
                continue;
            }

            // Message broadcast (par défaut)
            const message = {
                action: CLIENT_ACTIONS.BROADCAST,
                content: input,
                timestamp: new Date().toISOString()
            };
            client.write(JSON.stringify(message) + '\n');

        } catch (error) {
            ui.displayError(error.message);
        }
    }
}

// Gestion de la fermeture propre
process.on('SIGINT', () => {
    console.log(chalk.yellow('\nDéconnexion...'));
    client.end();
    process.exit(0);
});