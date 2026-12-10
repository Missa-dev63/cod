(function () {
    const logger = window.ChatLogger;

    let socket = null;
    let currentUser = '';
    let currentMode = 'broadcast'; // 'broadcast' | 'private' | 'group'
    let activeGroup = null;
    let onlineUsers = [];
    let groupsCache = [];

    // DOM Elements
    const loginScreen = document.getElementById('login-screen');
    const loginForm = document.getElementById('login-form');
    const loginUsername = document.getElementById('login-username');
    const loginPassword = document.getElementById('login-password');
    const loginError = document.getElementById('login-error');
    const appEl = document.getElementById('app');

    const statusDot = document.getElementById('status-dot');
    const connectionLabel = document.getElementById('connection-label');
    const currentUsernameEl = document.getElementById('current-username');
    const onlineCountEl = document.getElementById('online-count');
    const usersListEl = document.getElementById('users-list');
    const groupsListEl = document.getElementById('groups-list');
    const privateRecipientEl = document.getElementById('private-recipient');

    const chatTitleEl = document.getElementById('chat-title');
    const chatSubtitleEl = document.getElementById('chat-subtitle');
    const groupToolbarEl = document.getElementById('group-toolbar');
    const messagesContainer = document.getElementById('messages-container');
    const messageForm = document.getElementById('message-form');
    const messageInput = document.getElementById('message-input');
    const btnSendMsg = document.getElementById('btn-send-msg');

    const tabBroadcast = document.getElementById('tab-broadcast');
    const tabPrivate = document.getElementById('tab-private');
    const toggleDebug = document.getElementById('toggle-debug');
    const toastContainer = document.getElementById('toast-container');

    toggleDebug.checked = logger.isDebugEnabled();
    toggleDebug.addEventListener('change', () => {
        logger.setDebugEnabled(toggleDebug.checked);
        showToast(toggleDebug.checked ? 'Mode Debug activé' : 'Mode Debug désactivé', 'info');
    });

    function showToast(text, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = text;
        toastContainer.appendChild(toast);
        setTimeout(() => toast.remove(), 4000);
    }

    function scrollToBottom() {
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    function appendMessage({ sender, msg, timestamp, variant = 'normal', badge = '' }) {
        const card = document.createElement('div');
        if (variant === 'system') {
            card.className = 'msg-card system';
            card.textContent = msg;
        } else {
            const isSelf = sender === currentUser;
            card.className = `msg-card ${isSelf ? 'self' : ''} ${variant === 'private' ? 'private' : ''}`;
            const time = timestamp ? new Date(timestamp).toLocaleTimeString() : new Date().toLocaleTimeString();
            const meta = document.createElement('div');
            meta.className = 'msg-meta';
            meta.innerHTML = `<strong>${escapeHtml(sender)}</strong>${badge ? `<span>${escapeHtml(badge)}</span>` : ''}<span>${time}</span>`;
            const body = document.createElement('div');
            body.className = 'msg-body';
            body.textContent = msg;
            card.appendChild(meta);
            card.appendChild(body);
        }
        messagesContainer.appendChild(card);
        scrollToBottom();
    }

    function escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function emitAction(payload) {
        if (!socket || !socket.connected) {
            showToast('Non connecté au serveur', 'error');
            return;
        }
        logger.debug('WS:SEND', payload.action, payload);
        socket.emit('send', payload);
    }

    function renderUsers() {
        onlineCountEl.textContent = String(onlineUsers.length);
        usersListEl.innerHTML = '';
        const prevSelected = privateRecipientEl.value;
        privateRecipientEl.innerHTML = '<option value="">Choisir un destinataire...</option>';

        onlineUsers.forEach((user) => {
            const li = document.createElement('li');
            li.innerHTML = `<span>${escapeHtml(user)}${user === currentUser ? ' (vous)' : ''}</span><span class="dot online"></span>`;
            if (user !== currentUser) {
                li.addEventListener('click', () => {
                    switchMode('private');
                    privateRecipientEl.value = user;
                });
                const opt = document.createElement('option');
                opt.value = user;
                opt.textContent = user;
                privateRecipientEl.appendChild(opt);
            }
            usersListEl.appendChild(li);
        });

        if (prevSelected && onlineUsers.includes(prevSelected)) {
            privateRecipientEl.value = prevSelected;
        }
    }

    function renderGroups() {
        groupsListEl.innerHTML = '';
        groupsCache.forEach((g) => {
            const li = document.createElement('li');
            if (currentMode === 'group' && activeGroup === g.name) {
                li.classList.add('active');
            }
            const statusText = g.isMember ? `${g.membersCount} mbr` : g.isInvited ? 'Invité' : 'Rejoindre';
            li.innerHTML = `
                <span>#${escapeHtml(g.name)}</span>
                <span>
                    <span class="badge ${g.visibility}">${g.visibility}</span>
                    <span class="badge">${statusText}</span>
                </span>
            `;
            li.addEventListener('click', () => {
                if (g.isMember) {
                    switchMode('group', g.name);
                    emitAction({ action: 'msgs', sender: currentUser, group: g.name });
                } else {
                    emitAction({ action: 'join', sender: currentUser, group: g.name });
                }
            });
            groupsListEl.appendChild(li);
        });
    }

    function switchMode(mode, groupName = null) {
        currentMode = mode;
        activeGroup = groupName;
        tabBroadcast.classList.toggle('active', mode === 'broadcast');
        tabPrivate.classList.toggle('active', mode === 'private');
        privateRecipientEl.classList.toggle('hidden', mode !== 'private');
        groupToolbarEl.classList.toggle('hidden', mode !== 'group');

        if (mode === 'broadcast') {
            chatTitleEl.textContent = '# Général (Broadcast)';
            chatSubtitleEl.textContent = 'Messages visibles par tous les utilisateurs connectés';
            btnSendMsg.textContent = 'Envoyer à tous';
        } else if (mode === 'private') {
            chatTitleEl.textContent = '🔒 Message Privé';
            chatSubtitleEl.textContent = 'Sélectionnez un destinataire et envoyez un message privé';
            btnSendMsg.textContent = 'Envoyer en privé';
        } else if (mode === 'group') {
            chatTitleEl.textContent = `# Groupe : ${groupName}`;
            chatSubtitleEl.textContent = 'Discussion de groupe persistée dans SQLite';
            btnSendMsg.textContent = `Envoyer à #${groupName}`;
        }
        renderGroups();
    }

    function connectAndLogin(username, password) {
        if (socket) {
            socket.disconnect();
        }
        socket = io();

        socket.on('connect', () => {
            logger.debug('WS:OPEN', 'Connecté au serveur Socket.IO', { id: socket.id });
            statusDot.className = 'dot online';
            connectionLabel.textContent = 'En ligne';
            emitAction({
                action: 'client-hello',
                sender: username,
                password: password || undefined
            });
        });

        socket.on('disconnect', (reason) => {
            logger.debug('WS:CLOSE', 'Déconnecté du serveur Socket.IO', { reason });
            statusDot.className = 'dot offline';
            connectionLabel.textContent = 'Hors ligne';
        });

        socket.on('connect_error', (err) => {
            logger.debug('WS:ERROR', 'Erreur de connexion WebSocket', err.message);
            showToast(`Erreur WebSocket : ${err.message}`, 'error');
        });

        socket.on('message', (data) => {
            logger.debug('WS:RECV', data.action || data.event, data);
            handleServerMessage(data);
        });
    }

    function handleServerMessage(data) {
        switch (data.action) {
            case 'server-hello-response':
                currentUser = data.username;
                currentUsernameEl.textContent = currentUser;
                loginScreen.classList.add('hidden');
                appEl.classList.remove('hidden');
                loginError.classList.add('hidden');
                messagesContainer.innerHTML = '';

                onlineUsers = data.users || [];
                groupsCache = data.groups || [];
                renderUsers();
                renderGroups();

                appendMessage({ variant: 'system', msg: data.msg });
                if (data.session && Array.isArray(data.session.messages) && data.session.messages.length > 0) {
                    appendMessage({ variant: 'system', msg: `— Session restaurée (${data.session.messages.length} messages) —` });
                    data.session.messages.forEach((m) => {
                        const badge = m.type === 'group' ? `[#${m.group}]` : m.type === 'private' ? `[PRIVÉ → ${m.recipient}]` : '[GÉNÉRAL]';
                        appendMessage({
                            sender: m.sender,
                            msg: m.msg,
                            timestamp: m.timestamp,
                            variant: m.type === 'private' ? 'private' : 'normal',
                            badge
                        });
                    });
                }
                showToast(`Connecté en tant que ${currentUser}`, 'success');
                break;

            case 'server-hello-failed':
                loginError.textContent = data.msg;
                loginError.classList.remove('hidden');
                if (socket) socket.disconnect();
                break;

            case 'server-notify-join':
                onlineUsers = data.users || onlineUsers;
                renderUsers();
                appendMessage({ variant: 'system', msg: `🟢 ${data.msg}` });
                showToast(data.msg, 'success');
                break;

            case 'server-notify-leave':
                onlineUsers = data.users || onlineUsers;
                renderUsers();
                appendMessage({ variant: 'system', msg: `🔴 ${data.msg}` });
                showToast(data.msg, 'warn');
                break;

            case 'server-list-response':
                onlineUsers = data.users || [];
                renderUsers();
                showToast(`Liste actualisée (${onlineUsers.length} en ligne)`, 'info');
                break;

            case 'server-broadcast':
                appendMessage({ sender: data.sender, msg: data.msg, timestamp: data.timestamp, badge: '[GÉNÉRAL]' });
                break;

            case 'server-private':
                appendMessage({
                    sender: data.sender,
                    msg: data.msg,
                    timestamp: data.timestamp,
                    variant: 'private',
                    badge: `[PRIVÉ → ${data.dest}]`
                });
                if (data.sender !== currentUser) {
                    showToast(`Message privé de ${data.sender}`, 'warn');
                }
                break;

            case 'server-cgroupe-response':
                groupsCache = data.groups || groupsCache;
                renderGroups();
                switchMode('group', data.group);
                appendMessage({ variant: 'system', msg: `✅ ${data.msg}` });
                showToast(data.msg, 'success');
                break;

            case 'server-join-response':
                groupsCache = data.groups || groupsCache;
                renderGroups();
                switchMode('group', data.group);
                appendMessage({ variant: 'system', msg: `✅ ${data.msg}` });
                (data.messages || []).forEach((m) => {
                    appendMessage({ sender: m.sender, msg: m.msg, timestamp: m.timestamp, badge: `[#${data.group}]` });
                });
                showToast(data.msg, 'success');
                break;

            case 'server-gbroadcast':
                appendMessage({ sender: data.sender, msg: data.msg, timestamp: data.timestamp, badge: `[#${data.group}]` });
                break;

            case 'server-groups-response':
                groupsCache = data.groups || [];
                renderGroups();
                break;

            case 'server-group-invitation':
                emitAction({ action: 'groups', sender: currentUser });
                appendMessage({ variant: 'system', msg: `📩 ${data.msg}` });
                showToast(data.msg, 'warn');
                break;

            case 'server-group-notify':
                emitAction({ action: 'groups', sender: currentUser });
                appendMessage({ variant: 'system', msg: `📢 ${data.msg}` });
                break;

            case 'server-leave-response':
                groupsCache = data.groups || groupsCache;
                switchMode('broadcast');
                appendMessage({ variant: 'system', msg: data.msg });
                showToast(data.msg, 'info');
                break;

            case 'server-members-response':
                appendMessage({
                    variant: 'system',
                    msg: `👥 Membres de #${data.group} (${data.visibility}, owner: ${data.owner}) : ${data.members.join(', ')}`
                });
                break;

            case 'server-msgs-response':
                appendMessage({ variant: 'system', msg: `📜 Historique de #${data.group} (${data.messages.length} messages)` });
                (data.messages || []).forEach((m) => {
                    appendMessage({ sender: m.sender, msg: m.msg, timestamp: m.timestamp, badge: `[#${data.group}]` });
                });
                break;

            case 'server-states-response': {
                const summary = (data.states || []).map((s) => `• [${s.event}] ${s.details}`).join('\n') || 'Aucun évènement.';
                appendMessage({ variant: 'system', msg: `📋 Évènements de #${data.group} :\n${summary}` });
                break;
            }

            case 'server-session-saved':
                showToast(data.msg, 'success');
                appendMessage({ variant: 'system', msg: `💾 ${data.msg}` });
                break;

            case 'server-session-download': {
                const blob = new Blob([JSON.stringify(data.session, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `session_${currentUser}_${Date.now()}.json`;
                a.click();
                URL.revokeObjectURL(url);
                showToast('Session téléchargée (.json)', 'success');
                break;
            }

            case 'server-session-deleted':
                showToast(data.msg, 'warn');
                appendMessage({ variant: 'system', msg: `🗑️ ${data.msg}` });
                break;

            case 'server-quit-response':
                showToast(data.msg, 'info');
                if (socket) socket.disconnect();
                appEl.classList.add('hidden');
                loginScreen.classList.remove('hidden');
                break;

            case 'server-error':
                showToast(data.msg, 'error');
                appendMessage({ variant: 'system', msg: `⚠️ ${data.msg}` });
                break;

            default:
                if (data.msg) {
                    appendMessage({ variant: 'system', msg: data.msg });
                }
        }
    }

    // Event listeners
    loginForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const user = loginUsername.value.trim();
        const pwd = loginPassword.value;
        if (!user) return;
        connectAndLogin(user, pwd);
    });

    document.getElementById('btn-logout').addEventListener('click', () => {
        emitAction({ action: 'client-quit', sender: currentUser });
    });

    document.getElementById('btn-refresh-users').addEventListener('click', () => {
        emitAction({ action: 'client-list-clients', sender: currentUser });
    });

    document.getElementById('btn-refresh-groups').addEventListener('click', () => {
        emitAction({ action: 'groups', sender: currentUser });
    });

    document.getElementById('create-group-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const nameInput = document.getElementById('new-group-name');
        const visInput = document.getElementById('new-group-visibility');
        const name = nameInput.value.trim();
        if (!name) return;
        emitAction({ action: 'cgroupe', sender: currentUser, group: name, visibility: visInput.value });
        nameInput.value = '';
    });

    tabBroadcast.addEventListener('click', () => switchMode('broadcast'));
    tabPrivate.addEventListener('click', () => switchMode('private'));

    messageForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = messageInput.value.trim();
        if (!text) return;

        if (currentMode === 'broadcast') {
            emitAction({ action: 'client-broadcast', sender: currentUser, msg: text });
        } else if (currentMode === 'private') {
            const dest = privateRecipientEl.value;
            if (!dest) {
                showToast('Veuillez choisir un destinataire privé.', 'error');
                return;
            }
            emitAction({ action: 'client-send', sender: currentUser, dest, msg: text });
        } else if (currentMode === 'group' && activeGroup) {
            emitAction({ action: 'gbroadcast', sender: currentUser, group: activeGroup, msg: text });
        }
        messageInput.value = '';
    });

    // Actions de groupe
    document.getElementById('btn-group-invite').addEventListener('click', () => {
        const dest = document.getElementById('group-target-user').value.trim();
        if (!activeGroup || !dest) return showToast('Indiquez le pseudo à inviter.', 'error');
        emitAction({ action: 'invite', sender: currentUser, group: activeGroup, dest });
    });
    document.getElementById('btn-group-kick').addEventListener('click', () => {
        const dest = document.getElementById('group-target-user').value.trim();
        const reason = document.getElementById('group-reason').value.trim() || 'Exclu par le propriétaire';
        if (!activeGroup || !dest) return showToast('Indiquez le pseudo à exclure.', 'error');
        emitAction({ action: 'kick', sender: currentUser, group: activeGroup, dest, reason });
    });
    document.getElementById('btn-group-ban').addEventListener('click', () => {
        const dest = document.getElementById('group-target-user').value.trim();
        const reason = document.getElementById('group-reason').value.trim() || 'Banni par le propriétaire';
        if (!activeGroup || !dest) return showToast('Indiquez le pseudo à bannir.', 'error');
        emitAction({ action: 'ban', sender: currentUser, group: activeGroup, dest, reason });
    });
    document.getElementById('btn-group-unban').addEventListener('click', () => {
        const dest = document.getElementById('group-target-user').value.trim();
        if (!activeGroup || !dest) return showToast('Indiquez le pseudo à débannir.', 'error');
        emitAction({ action: 'unban', sender: currentUser, group: activeGroup, dest });
    });
    document.getElementById('btn-group-members').addEventListener('click', () => {
        if (activeGroup) emitAction({ action: 'members', sender: currentUser, group: activeGroup });
    });
    document.getElementById('btn-group-states').addEventListener('click', () => {
        if (activeGroup) emitAction({ action: 'states', sender: currentUser, group: activeGroup });
    });
    document.getElementById('btn-group-leave').addEventListener('click', () => {
        if (activeGroup) emitAction({ action: 'leave', sender: currentUser, group: activeGroup });
    });

    // Actions de session
    document.getElementById('btn-save-session').addEventListener('click', () => {
        emitAction({ action: 'save-session', sender: currentUser });
    });
    document.getElementById('btn-download-session').addEventListener('click', () => {
        emitAction({ action: 'download-session', sender: currentUser });
    });
    document.getElementById('btn-delete-session').addEventListener('click', () => {
        emitAction({ action: 'delete-session', sender: currentUser });
    });
})();
