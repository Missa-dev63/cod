const blessed = require('blessed');
const contrib = require('blessed-contrib');

class ChatUI {
    constructor(client) {
        this.client = client;
        this.screen = blessed.screen({ smartCSR: true });
        this.screen.title = `Chat - ${this.client.username}`;
        
        this.createLayout();
        this.setupEventHandlers();
        this.screen.render();
    }

    createLayout() {
        // Grille principale
        this.grid = new contrib.grid({ rows: 12, cols: 12, screen: this.screen });

        // Zone de chat (8/12 en hauteur, 9/12 en largeur)
        this.chatBox = this.grid.set(0, 0, 8, 9, blessed.box, {
            label: ' Chat ',
            border: { type: 'line' },
            scrollable: true,
            alwaysScroll: true,
            scrollbar: { ch: ' ', track: { bg: 'cyan' } }
        });

        // Liste des utilisateurs (4/12 en hauteur, 3/12 en largeur)
        this.userList = this.grid.set(0, 9, 4, 3, blessed.list, {
            label: ' Utilisateurs ',
            border: { type: 'line' },
            style: { selected: { bg: 'blue' } }
        });

        // Liste des groupes (4/12 en hauteur, 3/12 en largeur)
        this.groupList = this.grid.set(4, 9, 4, 3, blessed.list, {
            label: ' Groupes ',
            border: { type: 'line' },
            style: { selected: { bg: 'green' } }
        });

        // Zone de saisie (2/12 en hauteur, 12/12 en largeur)
        this.input = this.grid.set(8, 0, 2, 12, blessed.textbox, {
            bottom: 0,
            height: 3,
            inputOnFocus: true,
            label: ' Message ',
            border: { type: 'line' }
        });

        // Barre d'état (2/12 en hauteur, 12/12 en largeur)
        this.statusBar = this.grid.set(10, 0, 2, 12, blessed.box, {
            content: `Connecté en tant que ${this.client.username}`,
            border: { type: 'line' },
            style: { fg: 'white', bg: 'blue' }
        });

        // Styles communs
        [this.chatBox, this.userList, this.groupList, this.input, this.statusBar].forEach(el => {
            el.style = {
                fg: 'white',
                border: { fg: '#f0f0f0' },
                ...el.style
            };
        });

        this.input.focus();
    }

    setupEventHandlers() {
        // Envoyer un message avec Entrée
        this.input.key(['enter'], () => {
            const input = this.input.getValue();
            if (input.trim()) {
                this.client.handleInput(input);
                this.input.clearValue();
                this.screen.render();
            }
        });

        // Navigation avec Tab
        this.screen.key(['tab'], () => {
            if (this.screen.focused === this.input) {
                this.userList.focus();
            } else if (this.screen.focused === this.userList) {
                this.groupList.focus();
            } else {
                this.input.focus();
            }
            this.screen.render();
        });

        // Quitter avec Ctrl+C
        this.screen.key(['C-c'], () => process.exit(0));
    }

    // Méthodes pour mettre à jour l'interface
    addMessage(sender, message) {
        const formatted = `{bold}${sender}:{/bold} ${message}`;
        this.appendToChat(formatted);
    }

    addSystemMessage(message) {
        this.appendToChat(`{yellow-fg}${message}{/yellow-fg}`);
    }

    addGroupMessage(group, sender, message) {
        const formatted = `[{green-fg}${group}{/green-fg}] {bold}${sender}:{/bold} ${message}`;
        this.appendToChat(formatted);
    }

    appendToChat(message) {
        this.chatBox.pushLine(message);
        this.chatBox.setScrollPerc(100);
        this.screen.render();
    }

    updateUserList(users) {
        this.userList.setItems(Array.isArray(users) ? users : []);
        this.screen.render();
    }

    updateGroupsList(groups) {
        this.groupList.setItems(Array.isArray(groups) ? groups : []);
        this.screen.render();
    }

    updateStatus(message) {
        this.statusBar.setContent(message);
        this.screen.render();
    }

    // Gestion des erreurs
    showError(message) {
        this.appendToChat(`{red-fg}Erreur:{/red-fg} ${message}`);
    }

    // Nettoyage
    destroy() {
        this.screen.destroy();
    }
}

module.exports = ChatUI;