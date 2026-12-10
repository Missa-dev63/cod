const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { io } = require('./client/node_modules/socket.io-client');
const { createTD6Server } = require('./server/server');

function createClient(port) {
    return new Promise((resolve, reject) => {
        const socket = io(`http://127.0.0.1:${port}`, { transports: ['websocket'] });
        const queue = [];
        const waiters = [];

        socket.on('message', (msg) => {
            if (waiters.length > 0) {
                const next = waiters.shift();
                next(msg);
            } else {
                queue.push(msg);
            }
        });

        socket.on('connect', () => {
            resolve({
                socket,
                send(payload) {
                    socket.emit('send', payload);
                },
                nextMessage(predicate = () => true, timeoutMs = 4000) {
                    return new Promise((res, rej) => {
                        for (let i = 0; i < queue.length; i++) {
                            if (predicate(queue[i])) return res(queue.splice(i, 1)[0]);
                        }
                        const timer = setTimeout(() => rej(new Error('Timeout waiting for TD6 message')), timeoutMs);
                        const handler = (msg) => {
                            if (predicate(msg)) {
                                clearTimeout(timer);
                                res(msg);
                            } else {
                                queue.push(msg);
                                waiters.push(handler);
                            }
                        };
                        waiters.push(handler);
                    });
                },
                close() {
                    socket.disconnect();
                }
            });
        });

        socket.on('connect_error', reject);
    });
}

function httpGet(port, urlPath) {
    return new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${port}${urlPath}`, (res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({ status: res.statusCode, body }));
        }).on('error', reject);
    });
}

async function run() {
    const dbPath = path.join(__dirname, 'test_td6_tmp.sqlite');
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

    const server = createTD6Server({ port: 0, dbPath });
    const addr = await server.start();

    try {
        // 1. Vérifier que l'interface Web (PART III) est bien servie
        const page = await httpGet(addr.port, '/');
        assert.strictEqual(page.status, 200);
        assert.ok(page.body.includes('ESTLC Messagerie'));

        // 2. Connexion de deux clients
        const alice = await createClient(addr.port);
        const bob = await createClient(addr.port);

        alice.send({ action: 'client-hello', sender: 'alice', password: 'pw1' });
        const aHello = await alice.nextMessage((m) => m.action === 'server-hello-response');
        assert.strictEqual(aHello.username, 'alice');

        bob.send({ action: 'client-hello', sender: 'bob', password: 'pw2' });
        const bHello = await bob.nextMessage((m) => m.action === 'server-hello-response');
        assert.strictEqual(bHello.username, 'bob');

        // 3. Broadcast + Privé
        alice.send({ action: 'client-broadcast', sender: 'alice', msg: 'Hello tout le monde' });
        const bBroad = await bob.nextMessage((m) => m.action === 'server-broadcast');
        assert.strictEqual(bBroad.msg, 'Hello tout le monde');

        alice.send({ action: 'client-send', sender: 'alice', dest: 'bob', msg: 'Secret pour Bob' });
        const bPriv = await bob.nextMessage((m) => m.action === 'server-private');
        assert.strictEqual(bPriv.msg, 'Secret pour Bob');

        // 4. Groupe privé : refus sans invitation, succès après invitation
        alice.send({ action: 'cgroupe', sender: 'alice', group: 'vip', visibility: 'private' });
        const cgRes = await alice.nextMessage((m) => m.action === 'server-cgroupe-response');
        assert.strictEqual(cgRes.visibility, 'private');

        bob.send({ action: 'join', sender: 'bob', group: 'vip' });
        const joinDenied = await bob.nextMessage((m) => m.event === 'error.group.inviteRequired');
        assert.strictEqual(joinDenied.action, 'server-error');

        alice.send({ action: 'invite', sender: 'alice', group: 'vip', dest: 'bob' });
        const inv = await bob.nextMessage((m) => m.action === 'server-group-invitation');
        assert.strictEqual(inv.group, 'vip');

        bob.send({ action: 'join', sender: 'bob', group: 'vip' });
        const joinOk = await bob.nextMessage((m) => m.action === 'server-join-response');
        assert.strictEqual(joinOk.status, 'ok');

        alice.send({ action: 'gbroadcast', sender: 'alice', group: 'vip', msg: 'Bienvenue dans #vip' });
        const gMsg = await bob.nextMessage((m) => m.action === 'server-gbroadcast');
        assert.strictEqual(gMsg.msg, 'Bienvenue dans #vip');

        // 5. Session save / download / reconnect restore / delete
        alice.send({ action: 'save-session', sender: 'alice' });
        const saved = await alice.nextMessage((m) => m.action === 'server-session-saved');
        assert.strictEqual(saved.status, 'ok');

        alice.send({ action: 'download-session', sender: 'alice' });
        const dl = await alice.nextMessage((m) => m.action === 'server-session-download');
        assert.strictEqual(dl.session.username, 'alice');
        assert.ok(dl.session.messages.length >= 3);

        alice.close();
        bob.close();

        // Reconnexion d'Alice et vérification de la restauration de session
        await new Promise((r) => setTimeout(r, 150));
        const alice2 = await createClient(addr.port);
        alice2.send({ action: 'client-hello', sender: 'alice', password: 'pw1' });
        const restored = await alice2.nextMessage((m) => m.action === 'server-hello-response');
        assert.ok(restored.session.groups.some((g) => g.name === 'vip'));
        assert.ok(restored.session.messages.length >= 3);

        alice2.send({ action: 'delete-session', sender: 'alice' });
        const del = await alice2.nextMessage((m) => m.action === 'server-session-deleted');
        assert.strictEqual(del.status, 'ok');
        alice2.close();

        console.log('✅ Tous les tests TD6 (WebSocket, SQLite, Groupes privés/invitations, Sessions, UI Web) ont réussi !');
    } finally {
        await server.stop();
        if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    }
}

run().catch((err) => {
    console.error('❌ Échec test TD6:', err);
    process.exit(1);
});
