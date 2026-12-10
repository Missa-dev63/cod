const net = require('net');
const readline = require('readline');
const { argv } = require('yargs');
const { createKeyPair, deriveSharedKey, encryptPayload, decryptPayload } = require('../shared/crypto');

const HOST = argv.host || '127.0.0.1';
const PORT = Number(argv.port || 8080);

class TD5Client {
    constructor({ host = HOST, port = PORT, username = argv.name, password = argv.password } = {}) {
        this.host = host;
        this.port = port;
        this.username = username || '';
        this.password = password || '';
        this.sharedKey = null;
        this.ecdh = null;
        this.socket = null;
        this.rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    }

    send(payload) {
        const out = this.sharedKey ? encryptPayload(payload, this.sharedKey) : payload;
        this.socket.write(JSON.stringify(out) + '\n');
    }

    start() {
        const { ecdh, publicKey } = createKeyPair();
        this.ecdh = ecdh;

        this.socket = net.createConnection({ host: this.host, port: this.port }, () => {
            console.log(`Connecté au serveur ${this.host}:${this.port}. Négociation ECDH...`);
            this.socket.write(JSON.stringify({ action: 'ecdh-init', publicKey }) + '\n');
        });

        let buffer = '';
        this.socket.on('data', (chunk) => {
            buffer += chunk.toString();
            let idx;
            while ((idx = buffer.indexOf('\n')) !== -1) {
                const line = buffer.slice(0, idx).trim();
                buffer = buffer.slice(idx + 1);
                if (!line) continue;
                try {
                    let msg = JSON.parse(line);
                    if (msg.encrypted && this.sharedKey) {
                        msg = decryptPayload(msg, this.sharedKey);
                    }
                    this.handleServerMessage(msg);
                } catch (err) {
                    console.error('Erreur de réception:', err.message);
                }
            }
        });

        this.socket.on('close', () => {
            console.log('\nConnexion fermée.');
            this.rl.close();
            process.exit(0);
        });

        this.socket.on('error', (err) => {
            console.error('Erreur réseau:', err.message);
        });
    }

    promptAuth() {
        const askPass = () => {
            if (this.password) {
                this.send({ action: 'client-auth', username: this.username, password: this.password });
                this.bindInput();
            } else {
                this.rl.question('Mot de passe : ', (pwd) => {
                    this.password = pwd;
                    this.send({ action: 'client-auth', username: this.username, password: this.password });
                    this.bindInput();
                });
            }
        };

        if (this.username) {
            askPass();
        } else {
            this.rl.question('Nom d’utilisateur : ', (name) => {
                this.username = name.trim();
                askPass();
            });
        }
    }

    bindInput() {
        console.log('Commandes : b;<msg> | s;<dest>;<msg> | ls; | cg;<grp> | j;<grp> | bg;<grp>;<msg> | members;<grp> | messages;<grp> | groups; | leave;<grp> | invite;<grp>;<dest> | kick;<grp>;<dest>;<raison> | ban;<grp>;<dest>;<raison> | unban;<grp>;<dest> | states;<grp> | q;');
        this.rl.on('line', (line) => {
            const trimmed = line.trim();
            if (!trimmed) return;
            const parts = trimmed.split(';');
            const cmd = parts[0].toLowerCase();

            switch (cmd) {
                case 'b':
                    this.send({ action: 'client-broadcast', sender: this.username, msg: parts.slice(1).join(';') });
                    break;
                case 's':
                    this.send({ action: 'client-send', sender: this.username, dest: parts[1], msg: parts.slice(2).join(';') });
                    break;
                case 'ls':
                    this.send({ action: 'client-list', sender: this.username });
                    break;
                case 'cg':
                    this.send({ action: 'cgroupe', sender: this.username, group: parts[1] });
                    break;
                case 'j':
                    this.send({ action: 'join', sender: this.username, group: parts[1] });
                    break;
                case 'bg':
                    this.send({ action: 'gbroadcast', sender: this.username, group: parts[1], msg: parts.slice(2).join(';') });
                    break;
                case 'members':
                    this.send({ action: 'members', sender: this.username, group: parts[1] });
                    break;
                case 'messages':
                    this.send({ action: 'msgs', sender: this.username, group: parts[1] });
                    break;
                case 'groups':
                    this.send({ action: 'groups', name: this.username });
                    break;
                case 'leave':
                    this.send({ action: 'leave', sender: this.username, group: parts[1] });
                    break;
                case 'invite':
                    this.send({ action: 'invite', sender: this.username, group: parts[1], dest: parts[2] });
                    break;
                case 'kick':
                    this.send({ action: 'kick', sender: this.username, group: parts[1], dest: parts[2], reason: parts.slice(3).join(';') });
                    break;
                case 'ban':
                    this.send({ action: 'ban', sender: this.username, group: parts[1], dest: parts[2], reason: parts.slice(3).join(';') });
                    break;
                case 'unban':
                    this.send({ action: 'unban', sender: this.username, group: parts[1], dest: parts[2] });
                    break;
                case 'states':
                    this.send({ action: 'states', sender: this.username, group: parts[1] });
                    break;
                case 'q':
                    this.send({ action: 'client-quit', sender: this.username });
                    break;
                default:
                    this.send({ action: 'client-broadcast', sender: this.username, msg: trimmed });
            }
        });
    }

    handleServerMessage(msg) {
        if (msg.action === 'ecdh-ready' && msg.publicKey) {
            this.sharedKey = deriveSharedKey(this.ecdh, msg.publicKey);
            console.log('🔒 Canal chiffré AES-256-CBC établi.');
            this.promptAuth();
            return;
        }
        console.log('[SERVEUR]', JSON.stringify(msg));
    }
}

if (require.main === module) {
    new TD5Client().start();
}

module.exports = TD5Client;
