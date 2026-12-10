const blessed = require('blessed');
const contrib = require('blessed-contrib');
const chalk = require('chalk');

class ChatUI {
    constructor(client) {
        this.client = client;
        this.screen = blessed.screen({
            smartCSR: true,
            title: 'Chat Application'
        });

        // Configuration des couleurs et du style
        const style = {
            border: {
                type: 'line'
            },
            style: {
                fg: 'white',
                border: {
                    fg: '#f0f0f0'
                }
            }
        };

        // Création des composants
        this.chatBox = blessed.box({
            ...style,
            top: 0,
            left: 0,
            width: '70%',
            height: '80%',
            label: ' Messages ',
            scrollable: true,
            alwaysScroll: true,
            scrollbar: {
                ch: ' ',
                inverse: true
            },
            keys: true,
            mouse: true
        });

        this.usersBox = blessed.list({
            ...style,
            top: 0,
            right: 0,
            width: '30%',
            height: '80%',
            label: ' Utilisateurs ',
            items: [],
            keys: true,
            mouse: true,
            style: {
                selected: {
                    bg: 'blue'
                }
            }
        });

        this.input = blessed.textbox({
            bottom: 0,
            left: 0,
            width: '100%',
            height: '20%',
            inputOnFocus: true,
            border: 'line',
            keys: true,
            mouse: true,
            style: {
                fg: 'white',
                bg: 'black',
                focus: {
                    bg: 'blue'
                }
            }
        });

        // Ajout des composants à l'écran
        this.screen.append(this.chatBox);
        this.screen.append(this.usersBox);
        this.screen.append(this.input);

        // Gestion des événements
        this.input.key(['enter'], () => {
            const text = this.input.getValue();
            this.input.clearValue();
            this.screen.render();
            this.client.handleInput(text);
        });

        this.screen.key(['escape', 'q', 'C-c'], () => {
            this.client.quit();
        });

        this.screen.key(['tab'], () => {
            this.input.focus();
        });

        // Focus sur l'input par défaut
        this.input.focus();
        this.screen.render();
    }

    addMessage(sender, message) {
        const time = new Date().toLocaleTimeString();
        const formattedMessage = `[${time}] ${sender}: ${message}`;
        this.chatBox.pushLine(formattedMessage);
        this.chatBox.setScrollPerc(100);
        this.screen.render();
    }

    addSystemMessage(message) {
        const time = new Date().toLocaleTimeString();
        const formattedMessage = chalk.yellow(`[${time}] [SYSTÈME] ${message}`);
        this.chatBox.pushLine(formattedMessage);
        this.chatBox.setScrollPerc(100);
        this.screen.render();
    }

    updateUserList(users) {
        this.usersBox.setItems(users);
        this.screen.render();
    }

    start() {
        this.screen.render();
    }

    clearInput() {
        this.input.clearValue();
        this.screen.render();
    }

    destroy() {
        this.screen.destroy();
    }
}

module.exports = ChatUI;