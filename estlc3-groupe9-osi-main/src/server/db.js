const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');

const SALT_ROUNDS = 10;

class ChatDatabase {
    constructor(dbPath = path.join(__dirname, '../../chat_td5.sqlite')) {
        this.dbPath = dbPath;
        this.db = null;
    }

    init() {
        return new Promise((resolve, reject) => {
            this.db = new sqlite3.Database(this.dbPath, (err) => {
                if (err) return reject(err);
                this.db.serialize(() => {
                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS users (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            username TEXT UNIQUE NOT NULL,
                            password_hash TEXT NOT NULL,
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                        )
                    `);
                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS messages (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            sender TEXT NOT NULL,
                            recipient TEXT,
                            group_name TEXT,
                            content TEXT NOT NULL,
                            type TEXT NOT NULL,
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                        )
                    `);
                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS groups (
                            name TEXT PRIMARY KEY,
                            owner TEXT NOT NULL,
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                        )
                    `, (tableErr) => {
                        if (tableErr) return reject(tableErr);
                        resolve();
                    });
                });
            });
        });
    }

    run(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.run(sql, params, function (err) {
                if (err) return reject(err);
                resolve({ id: this.lastID, changes: this.changes });
            });
        });
    }

    get(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.get(sql, params, (err, row) => {
                if (err) return reject(err);
                resolve(row);
            });
        });
    }

    all(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.all(sql, params, (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    }

    async registerUser(username, password) {
        const existing = await this.get('SELECT id FROM users WHERE username = ?', [username]);
        if (existing) {
            return { ok: false, error: `L'utilisateur "${username}" existe déjà.` };
        }
        const hash = await bcrypt.hash(password, SALT_ROUNDS);
        await this.run('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, hash]);
        return { ok: true };
    }

    async authenticateUser(username, password) {
        const user = await this.get('SELECT * FROM users WHERE username = ?', [username]);
        if (!user) {
            // Auto-register si l'utilisateur n'existe pas encore
            const hash = await bcrypt.hash(password, SALT_ROUNDS);
            await this.run('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, hash]);
            return { ok: true, registered: true };
        }
        const match = await bcrypt.compare(password, user.password_hash);
        if (!match) {
            return { ok: false, error: 'Mot de passe incorrect.' };
        }
        return { ok: true, registered: false };
    }

    async saveMessage({ sender, recipient = null, group_name = null, content, type }) {
        return this.run(
            'INSERT INTO messages (sender, recipient, group_name, content, type) VALUES (?, ?, ?, ?, ?)',
            [sender, recipient, group_name, content, type]
        );
    }

    async getUserHistory(username, limit = 50) {
        return this.all(
            `SELECT sender, recipient, group_name, content, type, created_at
             FROM messages
             WHERE type = 'broadcast' OR sender = ? OR recipient = ?
             ORDER BY id DESC LIMIT ?`,
            [username, username, limit]
        );
    }

    close() {
        return new Promise((resolve, reject) => {
            if (!this.db) return resolve();
            this.db.close((err) => (err ? reject(err) : resolve()));
        });
    }
}

module.exports = ChatDatabase;
