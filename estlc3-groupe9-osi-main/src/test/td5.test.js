const assert = require('assert');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { createTD5Server } = require('../server/server_td5');
const { createKeyPair, deriveSharedKey, encryptPayload, decryptPayload } = require('../shared/crypto');

function createTestClient(port) {
    return new Promise((resolve, reject) => {
        const { ecdh, publicKey } = createKeyPair();
        let sharedKey = null;
        const queue = [];
        const waiters = [];

        const socket = net.createConnection({ host: '127.0.0.1', port }, () => {
            socket.write(JSON.stringify({ action: 'ecdh-init', publicKey }) + '\n');
        });

        let buffer = '';
        socket.on('data', (chunk) => {
            buffer += chunk.toString();
            let idx;
            while ((idx = buffer.indexOf('\n')) !== -1) {
                const line = buffer.slice(0, idx).trim();
                buffer = buffer.slice(idx + 1);
                if (!line) continue;
                let msg = JSON.parse(line);
                if (msg.encrypted && sharedKey) {
                    msg = decryptPayload(msg, sharedKey);
                }
                if (msg.action === 'ecdh-ready') {
                    sharedKey = deriveSharedKey(ecdh, msg.publicKey);
                    resolve(clientApi);
                } else if (waiters.length > 0) {
                    const w = waiters.shift();
                    w(msg);
                } else {
                    queue.push(msg);
                }
            }
        });

        socket.on('error', reject);

        const clientApi = {
            send(payload) {
                const out = encryptPayload(payload, sharedKey);
                socket.write(JSON.stringify(out) + '\n');
            },
            nextMessage(predicate = () => true, timeoutMs = 3000) {
                return new Promise((res, rej) => {
                    for (let i = 0; i < queue.length; i++) {
                        if (predicate(queue[i])) {
                            return res(queue.splice(i, 1)[0]);
                        }
                    }
                    const timer = setTimeout(() => rej(new Error('Timeout waiting for message')), timeoutMs);
                    const check = (msg) => {
                        if (predicate(msg)) {
                            clearTimeout(timer);
                            res(msg);
                        } else {
                            queue.push(msg);
                            waiters.push(check);
                        }
                    };
                    waiters.push(check);
                });
            },
            close() {
                socket.destroy();
            }
        };
    });
}

async function run() {
    const dbPath = path.join(__dirname, '../../test_td5_tmp.sqlite');
    if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);

    const srv = createTD5Server({ port: 0, dbPath });
    const addr = await srv.start();

    try {
        const alice = await createTestClient(addr.port);
        const bob = await createTestClient(addr.port);

        // Auth Alice & Bob over ECDH + AES-256-CBC
        alice.send({ action: 'client-auth', username: 'alice', password: 'secret123' });
        const aAuth = await alice.nextMessage((m) => m.action === 'auth-success');
        assert.strictEqual(aAuth.username, 'alice');

        bob.send({ action: 'client-auth', username: 'bob', password: 'bobpassword' });
        const bAuth = await bob.nextMessage((m) => m.action === 'auth-success');
        assert.strictEqual(bAuth.username, 'bob');

        // Private message
        alice.send({ action: 'client-send', dest: 'bob', msg: 'Salut Bob en privé' });
        const bPriv = await bob.nextMessage((m) => m.action === 'server-private');
        assert.strictEqual(bPriv.msg, 'Salut Bob en privé');

        // TD4 Groups: create, invite, join, gbroadcast, members, msgs, states, kick, ban, unban
        alice.send({ action: 'cgroupe', group: 'wob' });
        const cgRes = await alice.nextMessage((m) => m.action === 'cgroupe-response');
        assert.strictEqual(cgRes.status, 'ok');

        alice.send({ action: 'invite', group: 'wob', dest: 'bob' });
        const inv = await bob.nextMessage((m) => m.action === 'group-invitation');
        assert.strictEqual(inv.group, 'wob');

        bob.send({ action: 'join', group: 'wob' });
        const jRes = await bob.nextMessage((m) => m.action === 'join-response');
        assert.strictEqual(jRes.status, 'ok');

        alice.send({ action: 'gbroadcast', group: 'wob', msg: 'Bonjour groupe wob' });
        const gbMsg = await bob.nextMessage((m) => m.action === 'gbroadcast');
        assert.strictEqual(gbMsg.msg, 'Bonjour groupe wob');

        alice.send({ action: 'members', group: 'wob' });
        const memRes = await alice.nextMessage((m) => m.action === 'members-response');
        assert.deepStrictEqual(memRes.members.sort(), ['alice', 'bob']);

        alice.send({ action: 'msgs', group: 'wob' });
        const msgsRes = await alice.nextMessage((m) => m.action === 'msgs-response');
        assert.strictEqual(msgsRes.messages.length, 1);

        alice.send({ action: 'ban', group: 'wob', dest: 'bob', reason: 'test ban' });
        const banNotif = await bob.nextMessage((m) => m.action === 'group-banned');
        assert.strictEqual(banNotif.group, 'wob');

        alice.send({ action: 'unban', group: 'wob', dest: 'bob' });
        const unbanRes = await alice.nextMessage((m) => m.action === 'unban-response');
        assert.strictEqual(unbanRes.status, 'ok');

        alice.send({ action: 'states', group: 'wob' });
        const statesRes = await alice.nextMessage((m) => m.action === 'states-response');
        assert.ok(statesRes.states.length >= 5);

        alice.close();
        bob.close();

        // Verify wrong password is rejected by bcrypt
        const badAlice = await createTestClient(addr.port);
        badAlice.send({ action: 'client-auth', username: 'alice', password: 'wrongpassword' });
        const failRes = await badAlice.nextMessage((m) => m.action === 'auth-failed');
        assert.strictEqual(failRes.action, 'auth-failed');
        badAlice.close();

        console.log('✅ Tous les tests TD4 + TD5 (ECDH, AES-256-CBC, SQLite/bcrypt, Groupes) ont réussi !');
    } finally {
        await srv.stop();
        if (fs.existsSync(dbPath)) fs.unlinkSync(dbPath);
    }
}

run().catch((err) => {
    console.error('❌ Échec test TD5:', err);
    process.exit(1);
});
