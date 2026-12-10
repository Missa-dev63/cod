// src/client/gui.js
const blessed = require('blessed');
const contrib = require('blessed-contrib');

class ChatUI {
    constructor(client) {
        this.client = client;
        this.screen = blessed.screen({
            smartCSR: true,
            title: `Chat - ${this.client.username}`
        });

        // Création de la grille
        this.grid = new contrib.grid({ rows: 12, cols: 12, screen: this.screen });

        // Zone de chat
        this.chatBox = this.grid.set(0, 0, 9, 9, blessed.box, {
            label: ' Chat ',
            scrollable: true,
            alwaysScroll: true,
            scrollbar: {
                ch: ' ',
                inverse: true
            },
            mouse: true,
            border: {
                type: 'line'
            },
            style: {
                fg: 'white',
                border: {
                    fg: '#f0f0f0'
                }
            }
        });

        // Liste des utilisateurs
        this.userList = this.grid.set(0, 9, 9, 3, blessed.list, {
            label: ' Utilisateurs ',
            items: [],
            border: {
                type: 'line'
            },
            style: {
                selected: {
                    bg: 'blue'
                }
            }
        });

        // Liste des groupes
        this.groupsBox = this.grid.set(9, 0, 3, 6, blessed.list, {
            label: ' Mes Groupes ',
            items: [],
            border: {
                type: 'line'
            },
            style: {
                selected: {
                    bg: 'green'
                }
            }
        });

        // Zone de saisie
        this.input = this.grid.set(9, 6, 3, 6, blessed.textbox, {
            label: ' Message ',
            inputOnFocus: true,
            border: {
                type: 'line'
            }
        });

        // Gestion des événements
        this.input.key(['enter'], () => {
            const message = this.input.getValue();
            if (message.trim() !== '') {
                this.client.handleInput(message);
                this.input.clearValue();
                this.screen.render();
            }
        });

        // Touches de contrôle
        this.screen.key(['q', 'C-c'], () => {
            this.client.quit();
        });

        // Focus sur la zone de saisie
        this.screen.key(['tab', 'i'], () => {
            this.input.focus();
        });

        // Rendu initial
        this.screen.render();
    }

    addMessage(sender, message) {
        this.chatBox.pushLine(`{bold}${sender}:{/bold} ${message}`);
        this.chatBox.setScrollPerc(100);
        this.screen.render();
    }

    addSystemMessage(message) {
        this.chatBox.pushLine(`{bold}{blue-fg}${message}{/}`);
        this.chatBox.setScrollPerc(100);
        this.screen.render();
    }

    updateUserList(users) {
        this.userList.setItems(users);
        this.screen.render();
    }

    updateGroupsList(groups) {
        this.groupsBox.setItems(groups);
        this.screen.render();
    }

    destroy() {
        this.screen.destroy();
    }
}

module.exports = ChatUI;