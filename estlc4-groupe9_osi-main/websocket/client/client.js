const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { io } = require('socket.io-client');

const SERVER_URL = process.env.SERVER_URL || 'http://localhost:3636';
const socket = io(SERVER_URL);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

let nickname = '';
let password = '';
let isConnected = false;

function printHelp() {
    console.log(`
Commandes disponibles :
  b;<message>                      Diffuser un message à tous
  s;<dest>;<message>               Envoyer un message privé
  ls;                              Lister les utilisateurs connectés
  cg;<groupe>;[public|private]     Créer un groupe public ou privé
  j;<groupe>                       Rejoindre un groupe
  bg;<groupe>;<message>            Envoyer un message dans un groupe
  members;<groupe>                 Lister les membres d'un groupe
  messages;<groupe>                Afficher l'historique d'un groupe
  groups;                          Lister les groupes accessibles
  leave;<groupe>                   Quitter un groupe
  invite;<groupe>;<dest>           Inviter un utilisateur dans un groupe
  kick;<groupe>;<dest>;<raison>    Exclure un membre du groupe
  ban;<groupe>;<dest>;<raison>     Bannir un membre du groupe
  unban;<groupe>;<dest>            Débannir un utilisateur
  states;<groupe>                  Afficher les évènements d'un groupe
  save;                            Sauvegarder votre session
  dlsession;                       Télécharger votre session en JSON
  delsession;                      Supprimer votre session sauvegardée
  help;                            Afficher cette aide
  q;                               Quitter le chat
`);
}

rl.on('line', (rawLine) => {
    const line = rawLine.trim();
    if (!line) return rl.prompt(true);

    if (!isConnected) {
        console.log('Non connecté. Veuillez relancer le client.');
        return;
    }

    const parts = line.split(';');
    const cmd = parts[0].toLowerCase();

    switch (cmd) {
        case 'help':
            printHelp();
            break;
        case 'b':
            socket.emit('send', { action: 'client-broadcast', sender: nickname, msg: parts.slice(1).join(';') });
            break;
        case 's':
            socket.emit('send', { action: 'client-send', sender: nickname, dest: parts[1], msg: parts.slice(2).join(';') });
            break;
        case 'ls':
            socket.emit('send', { action: 'client-list-clients', sender: nickname });
            break;
        case 'cg':
            socket.emit('send', { action: 'cgroupe', sender: nickname, group: parts[1], visibility: parts[2] || 'public' });
            break;
        case 'j':
            socket.emit('send', { action: 'join', sender: nickname, group: parts[1] });
            break;
        case 'bg':
            socket.emit('send', { action: 'gbroadcast', sender: nickname, group: parts[1], msg: parts.slice(2).join(';') });
            break;
        case 'members':
            socket.emit('send', { action: 'members', sender: nickname, group: parts[1] });
            break;
        case 'messages':
            socket.emit('send', { action: 'msgs', sender: nickname, group: parts[1] });
            break;
        case 'groups':
            socket.emit('send', { action: 'groups', sender: nickname });
            break;
        case 'leave':
            socket.emit('send', { action: 'leave', sender: nickname, group: parts[1] });
            break;
        case 'invite':
            socket.emit('send', { action: 'invite', sender: nickname, group: parts[1], dest: parts[2] });
            break;
        case 'kick':
            socket.emit('send', { action: 'kick', sender: nickname, group: parts[1], dest: parts[2], reason: parts.slice(3).join(';') });
            break;
        case 'ban':
            socket.emit('send', { action: 'ban', sender: nickname, group: parts[1], dest: parts[2], reason: parts.slice(3).join(';') });
            break;
        case 'unban':
            socket.emit('send', { action: 'unban', sender: nickname, group: parts[1], dest: parts[2] });
            break;
        case 'states':
            socket.emit('send', { action: 'states', sender: nickname, group: parts[1] });
            break;
        case 'save':
            socket.emit('send', { action: 'save-session', sender: nickname });
            break;
        case 'dlsession':
            socket.emit('send', { action: 'download-session', sender: nickname });
            break;
        case 'delsession':
            socket.emit('send', { action: 'delete-session', sender: nickname });
            break;
        case 'q':
            isConnected = false;
            socket.emit('send', { action: 'client-quit', sender: nickname });
            break;
        default:
            console.log('Commande inconnue. Tapez "help;" pour la liste des commandes.');
    }
    rl.prompt(true);
});

socket.on('message', (data) => {
    switch (data.action) {
        case 'server-hello-response':
            isConnected = true;
            console.log(`\n✅ ${data.msg}`);
            if (data.session && data.session.messages && data.session.messages.length > 0) {
                console.log(`📜 Historique restauré (${data.session.messages.length} messages) :`);
                data.session.messages.slice(-10).forEach((m) => {
                    const scope = m.type === 'group' ? `[#${m.group}]` : m.type === 'private' ? `[PRIVÉ ${m.sender}→${m.recipient}]` : '[GÉNÉRAL]';
                    console.log(`   ${scope} ${m.sender}: ${m.msg}`);
                });
            }
            printHelp();
            break;

        case 'server-hello-failed':
            isConnected = false;
            console.log(`❌ ${data.msg}`);
            process.exit(1);
            break;

        case 'server-notify-join':
            console.log(`🟢 ${data.msg} (en ligne: ${(data.users || []).join(', ')})`);
            break;

        case 'server-notify-leave':
            console.log(`🔴 ${data.msg} (en ligne: ${(data.users || []).join(', ')})`);
            break;

        case 'server-broadcast':
            if (!data.self) console.log(`[GÉNÉRAL] ${data.sender}> ${data.msg}`);
            break;

        case 'server-private':
            if (!data.self) console.log(`[PRIVÉ] ${data.sender}> ${data.msg}`);
            break;

        case 'server-list-response':
            console.log(`👥 Utilisateurs en ligne (${data.users.length}) : ${data.users.join(', ')}`);
            break;

        case 'server-gbroadcast':
            console.log(`[#${data.group}] ${data.sender}> ${data.msg}`);
            break;

        case 'server-groups-response':
            console.log('📁 Groupes :');
            (data.groups || []).forEach((g) => {
                console.log(`   - ${g.name} (${g.visibility}, propriétaire: ${g.owner}, membres: ${g.membersCount})`);
            });
            break;

        case 'server-members-response':
            console.log(`👥 Membres de #${data.group} (${data.visibility}, owner: ${data.owner}) : ${data.members.join(', ')}`);
            break;

        case 'server-msgs-response':
            console.log(`📜 Messages de #${data.group} :`);
            (data.messages || []).forEach((m) => console.log(`   [${m.timestamp}] ${m.sender}: ${m.msg}`));
            break;

        case 'server-states-response':
            console.log(`📋 Évènements de #${data.group} :`);
            (data.states || []).forEach((s) => console.log(`   [${s.timestamp}] ${s.event} — ${s.details}`));
            break;

        case 'server-session-download': {
            const filename = `session_${nickname}_${Date.now()}.json`;
            const outPath = path.join(process.cwd(), filename);
            fs.writeFileSync(outPath, JSON.stringify(data.session, null, 2), 'utf8');
            console.log(`💾 Session téléchargée dans : ${outPath}`);
            break;
        }

        case 'server-quit-response':
            console.log(`👋 ${data.msg}`);
            process.exit(0);
            break;

        default:
            console.log(`[SERVEUR] ${data.msg || JSON.stringify(data)}`);
    }
    rl.prompt(true);
});

socket.on('connect', () => {
    const nameIdx = process.argv.indexOf('--name');
    const passIdx = process.argv.indexOf('--password');
    if (nameIdx !== -1 && process.argv[nameIdx + 1]) {
        nickname = process.argv[nameIdx + 1];
        password = passIdx !== -1 && process.argv[passIdx + 1] ? process.argv[passIdx + 1] : '';
        socket.emit('send', { action: 'client-hello', sender: nickname, password: password || undefined });
    } else {
        rl.question('Pseudo : ', (nameInput) => {
            nickname = nameInput.trim();
            rl.question('Mot de passe (optionnel) : ', (passInput) => {
                password = passInput.trim();
                socket.emit('send', { action: 'client-hello', sender: nickname, password: password || undefined });
            });
        });
    }
});

socket.on('disconnect', () => {
    if (isConnected) {
        console.log('\n⚠️ Déconnecté du serveur.');
    }
});
