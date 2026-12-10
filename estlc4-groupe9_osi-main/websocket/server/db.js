const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');

const SALT_ROUNDS = 10;

class TD6Database {
    constructor(dbPath = path.join(__dirname, 'chat_td6.sqlite')) {
        this.dbPath = dbPath;
        this.db = null;
    }

    init() {
        return new Promise((resolve, reject) => {
            this.db = new sqlite3.Database(this.dbPath, (err) => {
                if (err) return reject(err);
                this.db.serialize(() => {
                    this.db.run('PRAGMA foreign_keys = ON');

                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS users (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            username TEXT UNIQUE NOT NULL,
                            password_hash TEXT,
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                        )
                    `);

                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS groups (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            name TEXT UNIQUE NOT NULL,
                            owner TEXT NOT NULL,
                            visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN ('public', 'private')),
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                        )
                    `);

                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS group_members (
                            group_name TEXT NOT NULL,
                            username TEXT NOT NULL,
                            joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                            PRIMARY KEY (group_name, username),
                            FOREIGN KEY (group_name) REFERENCES groups(name) ON DELETE CASCADE
                        )
                    `);

                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS group_invitations (
                            group_name TEXT NOT NULL,
                            username TEXT NOT NULL,
                            invited_by TEXT NOT NULL,
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                            PRIMARY KEY (group_name, username),
                            FOREIGN KEY (group_name) REFERENCES groups(name) ON DELETE CASCADE
                        )
                    `);

                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS group_bans (
                            group_name TEXT NOT NULL,
                            username TEXT NOT NULL,
                            reason TEXT,
                            banned_by TEXT NOT NULL,
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                            PRIMARY KEY (group_name, username),
                            FOREIGN KEY (group_name) REFERENCES groups(name) ON DELETE CASCADE
                        )
                    `);

                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS messages (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            sender TEXT NOT NULL,
                            recipient TEXT,
                            group_name TEXT,
                            content TEXT NOT NULL,
                            msg_type TEXT NOT NULL CHECK(msg_type IN ('broadcast', 'private', 'group')),
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                        )
                    `);

                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS group_events (
                            id INTEGER PRIMARY KEY AUTOINCREMENT,
                            group_name TEXT NOT NULL,
                            event_type TEXT NOT NULL,
                            actor TEXT NOT NULL,
                            target TEXT,
                            details TEXT,
                            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                            FOREIGN KEY (group_name) REFERENCES groups(name) ON DELETE CASCADE
                        )
                    `);

                    this.db.run(`
                        CREATE TABLE IF NOT EXISTS user_sessions (
                            username TEXT PRIMARY KEY,
                            session_json TEXT NOT NULL,
                            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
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

    async authenticateOrRegister(username, password = null) {
        const user = await this.get('SELECT * FROM users WHERE username = ?', [username]);
        if (!user) {
            const hash = password ? await bcrypt.hash(String(password), SALT_ROUNDS) : null;
            await this.run('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, hash]);
            return { ok: true, registered: true };
        }
        if (user.password_hash) {
            if (!password) {
                return { ok: false, error: 'Mot de passe requis pour ce compte.' };
            }
            const valid = await bcrypt.compare(String(password), user.password_hash);
            if (!valid) {
                return { ok: false, error: 'Mot de passe incorrect.' };
            }
        }
        return { ok: true, registered: false };
    }

    async saveMessage({ sender, recipient = null, groupName = null, content, msgType }) {
        return this.run(
            'INSERT INTO messages (sender, recipient, group_name, content, msg_type) VALUES (?, ?, ?, ?, ?)',
            [sender, recipient, groupName, content, msgType]
        );
    }

    async createGroup(name, owner, visibility = 'public') {
        const vis = visibility === 'private' ? 'private' : 'public';
        await this.run('INSERT INTO groups (name, owner, visibility) VALUES (?, ?, ?)', [name, owner, vis]);
        await this.run('INSERT OR IGNORE INTO group_members (group_name, username) VALUES (?, ?)', [name, owner]);
        await this.addGroupEvent(name, 'group-created', owner, null, `Groupe ${vis} "${name}" créé par ${owner}`);
    }

    async getGroup(name) {
        return this.get('SELECT * FROM groups WHERE name = ?', [name]);
    }

    async listGroups(username) {
        return this.all(
            `SELECT g.name, g.owner, g.visibility, g.created_at,
                    (SELECT COUNT(*) FROM group_members gm WHERE gm.group_name = g.name) AS membersCount,
                    EXISTS(SELECT 1 FROM group_members gm WHERE gm.group_name = g.name AND gm.username = ?) AS isMember,
                    EXISTS(SELECT 1 FROM group_invitations gi WHERE gi.group_name = g.name AND gi.username = ?) AS isInvited
             FROM groups g
             WHERE g.visibility = 'public'
                OR EXISTS(SELECT 1 FROM group_members gm WHERE gm.group_name = g.name AND gm.username = ?)
                OR EXISTS(SELECT 1 FROM group_invitations gi WHERE gi.group_name = g.name AND gi.username = ?)
             ORDER BY g.name ASC`,
            [username, username, username, username]
        );
    }

    async isMember(groupName, username) {
        const row = await this.get('SELECT 1 FROM group_members WHERE group_name = ? AND username = ?', [groupName, username]);
        return !!row;
    }

    async isInvited(groupName, username) {
        const row = await this.get('SELECT 1 FROM group_invitations WHERE group_name = ? AND username = ?', [groupName, username]);
        return !!row;
    }

    async isBanned(groupName, username) {
        const row = await this.get('SELECT * FROM group_bans WHERE group_name = ? AND username = ?', [groupName, username]);
        return row || null;
    }

    async inviteUser(groupName, username, invitedBy) {
        await this.run(
            'INSERT OR REPLACE INTO group_invitations (group_name, username, invited_by) VALUES (?, ?, ?)',
            [groupName, username, invitedBy]
        );
        await this.addGroupEvent(groupName, 'member-invited', invitedBy, username, `${invitedBy} a invité ${username}`);
    }

    async joinGroup(groupName, username) {
        await this.run('INSERT OR IGNORE INTO group_members (group_name, username) VALUES (?, ?)', [groupName, username]);
        await this.run('DELETE FROM group_invitations WHERE group_name = ? AND username = ?', [groupName, username]);
        await this.addGroupEvent(groupName, 'member-joined', username, null, `${username} a rejoint le groupe`);
    }

    async leaveGroup(groupName, username) {
        await this.run('DELETE FROM group_members WHERE group_name = ? AND username = ?', [groupName, username]);
        await this.addGroupEvent(groupName, 'member-left', username, null, `${username} a quitté le groupe`);
    }

    async kickUser(groupName, username, actor, reason) {
        await this.run('DELETE FROM group_members WHERE group_name = ? AND username = ?', [groupName, username]);
        await this.addGroupEvent(groupName, 'member-kicked', actor, username, `${username} exclu par ${actor} (${reason})`);
    }

    async banUser(groupName, username, actor, reason) {
        await this.run('DELETE FROM group_members WHERE group_name = ? AND username = ?', [groupName, username]);
        await this.run('DELETE FROM group_invitations WHERE group_name = ? AND username = ?', [groupName, username]);
        await this.run(
            'INSERT OR REPLACE INTO group_bans (group_name, username, reason, banned_by) VALUES (?, ?, ?, ?)',
            [groupName, username, reason, actor]
        );
        await this.addGroupEvent(groupName, 'member-banned', actor, username, `${username} banni par ${actor} (${reason})`);
    }

    async unbanUser(groupName, username, actor) {
        await this.run('DELETE FROM group_bans WHERE group_name = ? AND username = ?', [groupName, username]);
        await this.addGroupEvent(groupName, 'member-unbanned', actor, username, `${username} débanni par ${actor}`);
    }

    async getGroupMembers(groupName) {
        const rows = await this.all('SELECT username, joined_at FROM group_members WHERE group_name = ? ORDER BY username ASC', [groupName]);
        return rows.map((r) => r.username);
    }

    async getGroupMessages(groupName, limit = 100) {
        return this.all(
            `SELECT id, sender, group_name AS "group", content AS msg, created_at AS timestamp
             FROM messages
             WHERE msg_type = 'group' AND group_name = ?
             ORDER BY id ASC LIMIT ?`,
            [groupName, limit]
        );
    }

    async addGroupEvent(groupName, eventType, actor, target, details) {
        return this.run(
            'INSERT INTO group_events (group_name, event_type, actor, target, details) VALUES (?, ?, ?, ?, ?)',
            [groupName, eventType, actor, target, details]
        );
    }

    async getGroupEvents(groupName) {
        return this.all(
            'SELECT event_type AS event, actor, target, details, created_at AS timestamp FROM group_events WHERE group_name = ? ORDER BY id ASC',
            [groupName]
        );
    }

    async buildUserSession(username) {
        const groups = await this.all(
            `SELECT g.name, g.owner, g.visibility
             FROM groups g
             INNER JOIN group_members gm ON gm.group_name = g.name
             WHERE gm.username = ?
             ORDER BY g.name ASC`,
            [username]
        );
        const invitations = await this.all(
            'SELECT group_name AS "group", invited_by AS invitedBy, created_at AS timestamp FROM group_invitations WHERE username = ?',
            [username]
        );
        const groupNames = groups.map((g) => g.name);
        const messages = await this.all(
            `SELECT id, sender, recipient, group_name AS "group", content AS msg, msg_type AS type, created_at AS timestamp
             FROM messages
             WHERE msg_type = 'broadcast'
                OR (msg_type = 'private' AND (sender = ? OR recipient = ?))
                OR (msg_type = 'group' AND group_name IN (${groupNames.length ? groupNames.map(() => '?').join(',') : "''"}))
             ORDER BY id ASC`,
            groupNames.length ? [username, username, ...groupNames] : [username, username]
        );

        return {
            username,
            exportedAt: new Date().toISOString(),
            groups,
            invitations,
            messages
        };
    }

    async saveUserSession(username) {
        const snapshot = await this.buildUserSession(username);
        await this.run(
            'INSERT OR REPLACE INTO user_sessions (username, session_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)',
            [username, JSON.stringify(snapshot)]
        );
        return snapshot;
    }

    async getSavedUserSession(username) {
        const row = await this.get('SELECT session_json, updated_at FROM user_sessions WHERE username = ?', [username]);
        if (row) {
            return JSON.parse(row.session_json);
        }
        return this.buildUserSession(username);
    }

    async deleteUserSession(username) {
        await this.run('DELETE FROM user_sessions WHERE username = ?', [username]);
        await this.run("DELETE FROM messages WHERE msg_type = 'private' AND (sender = ? OR recipient = ?)", [username, username]);
        return { deleted: true };
    }

    close() {
        return new Promise((resolve, reject) => {
            if (!this.db) return resolve();
            this.db.close((err) => (err ? reject(err) : resolve()));
        });
    }
}

module.exports = TD6Database;
