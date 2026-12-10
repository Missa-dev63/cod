const chalk = require('chalk');
const inquirer = require('inquirer');
const { MESSAGE_TYPES } = require('../shared/constants');

class ChatUI {
    constructor() {
        this.username = '';
        this.onlineUsers = [];
    }

    setUsername(username) {
        this.username = username;
    }

    async promptUsername() {
        const { username } = await inquirer.prompt([{
            type: 'input',
            name: 'username',
            message: 'Entrez votre nom d\'utilisateur:',
            validate: input => input.trim() ? true : 'Le nom d\'utilisateur ne peut pas être vide'
        }]);
        this.username = username.trim();
        return this.username;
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
        switch (message.type) {
            case MESSAGE_TYPES.NOTIFICATION:
                console.log(chalk.yellow(`\n[SYSTÈME] ${message.message}\n`));
                break;
            case MESSAGE_TYPES.MESSAGE:
                console.log(chalk.blue(`\n[${message.sender}] ${message.content}`));
                break;
            case MESSAGE_TYPES.PRIVATE:
                console.log(chalk.magenta(`\n[PRIVÉ de ${message.from}] ${message.content}`));
                break;
            case MESSAGE_TYPES.USER_LIST:
                console.log(chalk.green('\n=== Utilisateurs en ligne ==='));
                message.users.forEach(user => console.log(`- ${user}`));
                console.log('==============================\n');
                break;
            case MESSAGE_TYPES.ERROR:
                console.error(chalk.red(`\n[ERREUR] ${message.message}\n`));
                break;
            default:
                console.log(message);
        }
    }

    updateOnlineUsers(users) {
        this.onlineUsers = users;
        console.log(chalk.green(`\n${users.length} utilisateur(s) en ligne\n`));
    }

    displayError(error) {
        console.error(chalk.red(`\n[ERREUR] ${error}\n`));
    }

    displayWelcome() {
        console.log(chalk.green.bold('\n=== Bienvenue sur le chat OSI ===\n'));
        console.log('Commandes disponibles:');
        console.log('- Tapez votre message pour envoyer à tous');
        console.log('- Utilisez /msg destinataire message pour envoyer un message privé');
        console.log('- Tapez /users pour voir la liste des utilisateurs');
        console.log('- Tapez q ou q; pour quitter\n');
    }
}

module.exports = new ChatUI();