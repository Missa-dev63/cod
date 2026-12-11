'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { io } from 'socket.io-client';
import {
    MessageSquare,
    Users,
    Lock,
    Globe,
    Send,
    Search,
    RefreshCw,
    LogOut,
    Plus,
    Save,
    Download,
    Trash2,
    Info,
    X,
    CheckCheck,
    Bug,
    UserPlus,
    ShieldAlert,
    History,
} from 'lucide-react';
import logger from '../lib/logger';

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:3636';

const SENDER_COLORS = ['#53bdeb', '#00a884', '#f59e0b', '#e879f9', '#fb7185', '#38bdf8', '#a3e635'];
function getSenderColor(name = '') {
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
    return SENDER_COLORS[Math.abs(hash) % SENDER_COLORS.length];
}

function getInitials(name = '?') {
    return name.slice(0, 2).toUpperCase();
}

function formatTime(ts) {
    try {
        return new Date(ts || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
        return '';
    }
}

export default function WhatsAppChatPage() {
    const socketRef = useRef(null);
    const messagesEndRef = useRef(null);

    // Auth & Connection state
    const [authenticated, setAuthenticated] = useState(false);
    const [connected, setConnected] = useState(false);
    const [username, setUsername] = useState('');
    const [loginInput, setLoginInput] = useState('');
    const [passwordInput, setPasswordInput] = useState('');
    const [loginError, setLoginError] = useState('');

    // Data state
    const [onlineUsers, setOnlineUsers] = useState([]);
    const [groups, setGroups] = useState([]);
    const [threads, setThreads] = useState({ broadcast: [] });
    const [unread, setUnread] = useState({});

    // Active conversation: { type: 'broadcast' | 'private' | 'group', id: string }
    const [activeChat, setActiveChat] = useState({ type: 'broadcast', id: 'broadcast' });
    const activeChatRef = useRef(activeChat);
    useEffect(() => {
        activeChatRef.current = activeChat;
    }, [activeChat]);

    // UI Controls
    const [searchQuery, setSearchQuery] = useState('');
    const [filterTab, setFilterTab] = useState('all'); // 'all' | 'private' | 'groups'
    const [messageText, setMessageText] = useState('');
    const [showNewGroupModal, setShowNewGroupModal] = useState(false);
    const [newGroupName, setNewGroupName] = useState('');
    const [newGroupVis, setNewGroupVis] = useState('public');
    const [showGroupDrawer, setShowGroupDrawer] = useState(false);
    const [groupMembers, setGroupMembers] = useState([]);
    const [groupOwner, setGroupOwner] = useState('');
    const [groupStates, setGroupStates] = useState([]);
    const [targetUser, setTargetUser] = useState('');
    const [modReason, setModReason] = useState('');
    const [debugOn, setDebugOn] = useState(false);
    const [toasts, setToasts] = useState([]);

    useEffect(() => {
        setDebugOn(logger.isDebugEnabled());
        return () => {
            if (socketRef.current) socketRef.current.disconnect();
        };
    }, []);

    const activeKey = activeChat.type === 'broadcast'
        ? 'broadcast'
        : `${activeChat.type}:${activeChat.id}`;

    const activeMessages = threads[activeKey] || [];

    // Auto-scroll on new message
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [activeMessages.length, activeKey]);

    function addToast(text, type = 'info') {
        const id = `${Date.now()}-${Math.random()}`;
        setToasts((prev) => [...prev, { id, text, type }]);
        setTimeout(() => {
            setToasts((prev) => prev.filter((t) => t.id !== id));
        }, 4000);
    }

    function pushMessage(threadKey, entry) {
        setThreads((prev) => ({
            ...prev,
            [threadKey]: [...(prev[threadKey] || []), entry],
        }));

        const cur = activeChatRef.current;
        const curKey = cur.type === 'broadcast' ? 'broadcast' : `${cur.type}:${cur.id}`;
        if (threadKey !== curKey && entry.kind !== 'system') {
            setUnread((prev) => ({ ...prev, [threadKey]: (prev[threadKey] || 0) + 1 }));
        }
    }

    function selectChat(type, id) {
        const key = type === 'broadcast' ? 'broadcast' : `${type}:${id}`;
        setActiveChat({ type, id });
        setUnread((prev) => ({ ...prev, [key]: 0 }));
        if (type !== 'group') {
            setShowGroupDrawer(false);
        }
    }

    function emitAction(payload) {
        const s = socketRef.current;
        if (!s || !s.connected) {
            addToast('Non connecté au serveur WebSocket', 'error');
            return;
        }
        logger.debug('WS:SEND', payload.action, payload);
        s.emit('send', payload);
    }

    function handleLogin(e) {
        e.preventDefault();
        const trimmed = loginInput.trim();
        if (!trimmed) return;
        setLoginError('');

        if (socketRef.current) socketRef.current.disconnect();

        const s = io(SOCKET_URL);
        socketRef.current = s;

        s.on('connect', () => {
            logger.debug('WS:OPEN', 'Connecté au serveur Socket.IO', { id: s.id, url: SOCKET_URL });
            setConnected(true);
            s.emit('send', {
                action: 'client-hello',
                sender: trimmed,
                password: passwordInput || undefined,
            });
        });

        s.on('disconnect', (reason) => {
            logger.debug('WS:CLOSE', 'Déconnecté du serveur Socket.IO', { reason });
            setConnected(false);
        });

        s.on('connect_error', (err) => {
            logger.debug('WS:ERROR', 'Erreur WebSocket', err.message);
            setLoginError(`Impossible de joindre le serveur (${SOCKET_URL}) : ${err.message}`);
            addToast(`Erreur WebSocket : ${err.message}`, 'error');
        });

        s.on('message', (data) => {
            logger.debug('WS:RECV', data.action || data.event, data);
            handleServerMessage(data, trimmed);
        });
    }

    function handleServerMessage(data, myUser) {
        const me = username || myUser;

        switch (data.action) {
            case 'server-hello-response': {
                setUsername(data.username);
                setAuthenticated(true);
                setOnlineUsers(data.users || []);
                setGroups(data.groups || []);
                setLoginError('');

                // Restaurer la session SQLite dans chaque fil de discussion
                const restored = { broadcast: [] };
                if (data.session && Array.isArray(data.session.messages)) {
                    for (const m of data.session.messages) {
                        if (m.type === 'broadcast') {
                            restored.broadcast.push({
                                id: `r-${m.id}`,
                                sender: m.sender,
                                msg: m.msg,
                                timestamp: m.timestamp,
                                kind: 'chat',
                            });
                        } else if (m.type === 'private') {
                            const peer = m.sender === data.username ? m.recipient : m.sender;
                            const k = `private:${peer}`;
                            if (!restored[k]) restored[k] = [];
                            restored[k].push({
                                id: `r-${m.id}`,
                                sender: m.sender,
                                msg: m.msg,
                                timestamp: m.timestamp,
                                kind: 'chat',
                            });
                        } else if (m.type === 'group' && m.group) {
                            const k = `group:${m.group}`;
                            if (!restored[k]) restored[k] = [];
                            restored[k].push({
                                id: `r-${m.id}`,
                                sender: m.sender,
                                msg: m.msg,
                                timestamp: m.timestamp,
                                kind: 'chat',
                            });
                        }
                    }
                }
                restored.broadcast.push({
                    id: `sys-welcome-${Date.now()}`,
                    msg: data.msg,
                    kind: 'system',
                });
                setThreads(restored);
                addToast(`Connecté en tant que ${data.username}`, 'info');
                break;
            }

            case 'server-hello-failed':
                setLoginError(data.msg);
                setAuthenticated(false);
                if (socketRef.current) socketRef.current.disconnect();
                break;

            case 'server-notify-join':
                setOnlineUsers(data.users || []);
                pushMessage('broadcast', { id: `sys-${Date.now()}`, msg: `🟢 ${data.msg}`, kind: 'system' });
                addToast(data.msg, 'info');
                break;

            case 'server-notify-leave':
                setOnlineUsers(data.users || []);
                pushMessage('broadcast', { id: `sys-${Date.now()}`, msg: `🔴 ${data.msg}`, kind: 'system' });
                addToast(data.msg, 'warn');
                break;

            case 'server-list-response':
                setOnlineUsers(data.users || []);
                addToast(`${(data.users || []).length} utilisateur(s) en ligne`, 'info');
                break;

            case 'server-broadcast':
                pushMessage('broadcast', {
                    id: `b-${Date.now()}-${Math.random()}`,
                    sender: data.sender,
                    msg: data.msg,
                    timestamp: data.timestamp,
                    kind: 'chat',
                });
                break;

            case 'server-private': {
                const peer = data.sender === me ? data.dest : data.sender;
                pushMessage(`private:${peer}`, {
                    id: `p-${Date.now()}-${Math.random()}`,
                    sender: data.sender,
                    msg: data.msg,
                    timestamp: data.timestamp,
                    kind: 'chat',
                });
                if (data.sender !== me) {
                    addToast(`Message privé de ${data.sender}`, 'warn');
                }
                break;
            }

            case 'server-cgroupe-response':
                setGroups(data.groups || []);
                selectChat('group', data.group);
                pushMessage(`group:${data.group}`, {
                    id: `sys-cg-${Date.now()}`,
                    msg: `✅ ${data.msg}`,
                    kind: 'system',
                });
                addToast(data.msg, 'info');
                break;

            case 'server-join-response':
                setGroups(data.groups || []);
                setThreads((prev) => ({
                    ...prev,
                    [`group:${data.group}`]: [
                        ...(data.messages || []).map((m) => ({
                            id: `gm-${m.id}`,
                            sender: m.sender,
                            msg: m.msg,
                            timestamp: m.timestamp,
                            kind: 'chat',
                        })),
                        { id: `sys-j-${Date.now()}`, msg: `✅ ${data.msg}`, kind: 'system' },
                    ],
                }));
                selectChat('group', data.group);
                addToast(data.msg, 'info');
                break;

            case 'server-gbroadcast':
                pushMessage(`group:${data.group}`, {
                    id: `gb-${Date.now()}-${Math.random()}`,
                    sender: data.sender,
                    msg: data.msg,
                    timestamp: data.timestamp,
                    kind: 'chat',
                });
                break;

            case 'server-groups-response':
                setGroups(data.groups || []);
                break;

            case 'server-group-invitation':
                emitAction({ action: 'groups', sender: me });
                pushMessage('broadcast', { id: `inv-${Date.now()}`, msg: `📩 ${data.msg}`, kind: 'system' });
                addToast(data.msg, 'warn');
                break;

            case 'server-group-notify':
                emitAction({ action: 'groups', sender: me });
                if (data.group) {
                    pushMessage(`group:${data.group}`, {
                        id: `gn-${Date.now()}`,
                        msg: `📢 ${data.msg}`,
                        kind: 'system',
                    });
                }
                break;

            case 'server-members-response':
                setGroupMembers(data.members || []);
                setGroupOwner(data.owner || '');
                break;

            case 'server-states-response':
                setGroupStates(data.states || []);
                break;

            case 'server-msgs-response':
                setThreads((prev) => ({
                    ...prev,
                    [`group:${data.group}`]: (data.messages || []).map((m) => ({
                        id: `gm-${m.id}`,
                        sender: m.sender,
                        msg: m.msg,
                        timestamp: m.timestamp,
                        kind: 'chat',
                    })),
                }));
                break;

            case 'server-leave-response':
                setGroups(data.groups || []);
                selectChat('broadcast', 'broadcast');
                addToast(data.msg, 'info');
                break;

            case 'server-group-kicked':
            case 'server-group-banned':
                emitAction({ action: 'groups', sender: me });
                selectChat('broadcast', 'broadcast');
                addToast(data.msg, 'error');
                break;

            case 'server-session-saved':
                addToast(data.msg, 'info');
                break;

            case 'server-session-download': {
                const blob = new Blob([JSON.stringify(data.session, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `session_${me}_${Date.now()}.json`;
                a.click();
                URL.revokeObjectURL(url);
                addToast('Session téléchargée (.json)', 'info');
                break;
            }

            case 'server-session-deleted':
                addToast(data.msg, 'warn');
                break;

            case 'server-quit-response':
                addToast(data.msg, 'info');
                if (socketRef.current) socketRef.current.disconnect();
                setAuthenticated(false);
                setUsername('');
                break;

            case 'server-error':
                addToast(data.msg, 'error');
                break;

            default:
                if (data.msg) addToast(data.msg, 'info');
        }
    }

    function handleSendMessage(e) {
        e.preventDefault();
        const text = messageText.trim();
        if (!text) return;

        if (activeChat.type === 'broadcast') {
            emitAction({ action: 'client-broadcast', sender: username, msg: text });
        } else if (activeChat.type === 'private') {
            emitAction({ action: 'client-send', sender: username, dest: activeChat.id, msg: text });
        } else if (activeChat.type === 'group') {
            emitAction({ action: 'gbroadcast', sender: username, group: activeChat.id, msg: text });
        }
        setMessageText('');
    }

    function handleCreateGroup(e) {
        e.preventDefault();
        const name = newGroupName.trim();
        if (!name) return;
        emitAction({ action: 'cgroupe', sender: username, group: name, visibility: newGroupVis });
        setNewGroupName('');
        setShowNewGroupModal(false);
    }

    function openGroupInfo() {
        if (activeChat.type !== 'group') return;
        setShowGroupDrawer((prev) => {
            const next = !prev;
            if (next) {
                emitAction({ action: 'members', sender: username, group: activeChat.id });
                emitAction({ action: 'states', sender: username, group: activeChat.id });
            }
            return next;
        });
    }

    function toggleDebugMode() {
        const next = !debugOn;
        setDebugOn(next);
        logger.setDebugEnabled(next);
        addToast(next ? 'Mode Debug activé (console)' : 'Mode Debug désactivé', 'info');
    }

    // Filtered sidebar items
    const otherUsers = useMemo(
        () => onlineUsers.filter((u) => u !== username && u.toLowerCase().includes(searchQuery.toLowerCase())),
        [onlineUsers, username, searchQuery]
    );

    const filteredGroups = useMemo(
        () => groups.filter((g) => g.name.toLowerCase().includes(searchQuery.toLowerCase())),
        [groups, searchQuery]
    );

    const activeGroupObj = activeChat.type === 'group'
        ? groups.find((g) => g.name === activeChat.id)
        : null;

    // ─── ÉCRAN DE CONNEXION (STYLE WHATSAPP WEB) ────────────────────────
    if (!authenticated) {
        return (
            <div className="wa-login-page">
                <div className="wa-login-banner" />
                <div className="wa-login-card">
                    <div className="wa-login-brand">
                        <div className="wa-logo-circle">
                            <MessageSquare size={24} />
                        </div>
                        <div>
                            <h1>ESTLC WhatsApp Web</h1>
                            <p>Next.js · Socket.IO · SQLite3 · Groupes privés/publics</p>
                        </div>
                    </div>

                    <form className="wa-form" onSubmit={handleLogin}>
                        <div className="wa-field">
                            <label htmlFor="wa-user">Nom d&apos;utilisateur</label>
                            <input
                                id="wa-user"
                                className="wa-input"
                                type="text"
                                placeholder="Ex: alice"
                                value={loginInput}
                                onChange={(e) => setLoginInput(e.target.value)}
                                required
                                autoFocus
                            />
                        </div>
                        <div className="wa-field">
                            <label htmlFor="wa-pass">Mot de passe (optionnel, haché bcrypt)</label>
                            <input
                                id="wa-pass"
                                className="wa-input"
                                type="password"
                                placeholder="••••••••"
                                value={passwordInput}
                                onChange={(e) => setPasswordInput(e.target.value)}
                            />
                        </div>
                        <button type="submit" className="wa-btn-primary">
                            Se connecter au chat
                        </button>
                    </form>

                    {loginError && <div className="wa-error-box">{loginError}</div>}
                </div>
            </div>
        );
    }

    // ─── APPLICATION PRINCIPALE (STYLE WHATSAPP WEB) ────────────────────
    return (
        <div className={`wa-shell ${showGroupDrawer ? 'with-drawer' : ''}`}>
            {/* SIDEBAR GAUCHE */}
            <aside className="wa-sidebar">
                <header className="wa-header">
                    <div className="wa-user-chip">
                        <div className="wa-avatar">
                            {getInitials(username)}
                            <span className={`wa-status-dot ${connected ? '' : 'offline'}`} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                            <div className="wa-chat-name">{username}</div>
                            <div className="wa-chat-sub">
                                {connected ? `En ligne · ${onlineUsers.length} connecté(s)` : 'Hors ligne'}
                            </div>
                        </div>
                    </div>

                    <div className="wa-icon-actions">
                        <button
                            className="wa-icon-btn"
                            title="Créer un groupe (public/privé)"
                            onClick={() => setShowNewGroupModal(true)}
                        >
                            <Plus size={19} />
                        </button>
                        <button
                            className="wa-icon-btn"
                            title="Rafraîchir utilisateurs et groupes"
                            onClick={() => {
                                emitAction({ action: 'client-list-clients', sender: username });
                                emitAction({ action: 'groups', sender: username });
                            }}
                        >
                            <RefreshCw size={17} />
                        </button>
                        <button
                            className={`wa-icon-btn ${debugOn ? 'active' : ''}`}
                            title="Activer/Désactiver le mode Debug (DEBUG=true)"
                            onClick={toggleDebugMode}
                        >
                            <Bug size={17} />
                        </button>
                        <button
                            className="wa-icon-btn danger"
                            title="Se déconnecter (client-quit)"
                            onClick={() => emitAction({ action: 'client-quit', sender: username })}
                        >
                            <LogOut size={17} />
                        </button>
                    </div>
                </header>

                {/* Recherche & Filtres */}
                <div className="wa-search-wrap">
                    <div className="wa-search-box">
                        <Search size={16} />
                        <input
                            type="text"
                            placeholder="Rechercher un contact ou un groupe..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                    </div>
                    <div className="wa-pills">
                        <button
                            className={`wa-pill ${filterTab === 'all' ? 'active' : ''}`}
                            onClick={() => setFilterTab('all')}
                        >
                            Toutes
                        </button>
                        <button
                            className={`wa-pill ${filterTab === 'private' ? 'active' : ''}`}
                            onClick={() => setFilterTab('private')}
                        >
                            Contacts ({otherUsers.length})
                        </button>
                        <button
                            className={`wa-pill ${filterTab === 'groups' ? 'active' : ''}`}
                            onClick={() => setFilterTab('groups')}
                        >
                            Groupes ({filteredGroups.length})
                        </button>
                    </div>
                </div>

                {/* Liste des conversations */}
                <div className="wa-chat-list">
                    {/* Canal Général (Broadcast) */}
                    {filterTab === 'all' && (
                        <div
                            className={`wa-chat-item ${activeChat.type === 'broadcast' ? 'active' : ''}`}
                            onClick={() => selectChat('broadcast', 'broadcast')}
                        >
                            <div className="wa-avatar broadcast">
                                <Globe size={20} />
                            </div>
                            <div className="wa-chat-item-body">
                                <div className="wa-chat-item-top">
                                    <span className="wa-chat-name"># Général (Broadcast)</span>
                                    {unread.broadcast > 0 && (
                                        <span className="wa-badge green">{unread.broadcast}</span>
                                    )}
                                </div>
                                <div className="wa-chat-sub">Diffuser à tous les connectés</div>
                            </div>
                        </div>
                    )}

                    {/* Contacts privés */}
                    {(filterTab === 'all' || filterTab === 'private') &&
                        otherUsers.map((user) => {
                            const key = `private:${user}`;
                            return (
                                <div
                                    key={key}
                                    className={`wa-chat-item ${activeKey === key ? 'active' : ''}`}
                                    onClick={() => selectChat('private', user)}
                                >
                                    <div className="wa-avatar">
                                        {getInitials(user)}
                                        <span className="wa-status-dot" />
                                    </div>
                                    <div className="wa-chat-item-body">
                                        <div className="wa-chat-item-top">
                                            <span className="wa-chat-name">{user}</span>
                                            {unread[key] > 0 && (
                                                <span className="wa-badge green">{unread[key]}</span>
                                            )}
                                        </div>
                                        <div className="wa-chat-sub">Discussion privée · En ligne</div>
                                    </div>
                                </div>
                            );
                        })}

                    {/* Groupes publics & privés */}
                    {(filterTab === 'all' || filterTab === 'groups') &&
                        filteredGroups.map((g) => {
                            const key = `group:${g.name}`;
                            return (
                                <div
                                    key={key}
                                    className={`wa-chat-item ${activeKey === key ? 'active' : ''}`}
                                    onClick={() => {
                                        if (g.isMember) {
                                            selectChat('group', g.name);
                                            emitAction({ action: 'msgs', sender: username, group: g.name });
                                        } else {
                                            emitAction({ action: 'join', sender: username, group: g.name });
                                        }
                                    }}
                                >
                                    <div className="wa-avatar group">
                                        {g.visibility === 'private' ? <Lock size={18} /> : <Users size={18} />}
                                    </div>
                                    <div className="wa-chat-item-body">
                                        <div className="wa-chat-item-top">
                                            <span className="wa-chat-name">#{g.name}</span>
                                            <span className={`wa-badge ${g.visibility === 'private' ? 'warn' : 'green'}`}>
                                                {g.visibility}
                                            </span>
                                        </div>
                                        <div className="wa-chat-sub">
                                            {g.isMember
                                                ? `${g.membersCount} membre(s) · Proprio: ${g.owner}`
                                                : g.isInvited
                                                    ? '📩 Invité — Cliquer pour rejoindre'
                                                    : 'Cliquer pour rejoindre'}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                </div>

                {/* Barre Session SQLite */}
                <div className="wa-session-bar">
                    <button
                        className="wa-btn-secondary"
                        title="Sauvegarder la session dans SQLite"
                        onClick={() => emitAction({ action: 'save-session', sender: username })}
                    >
                        <Save size={14} /> Sauver
                    </button>
                    <button
                        className="wa-btn-secondary"
                        title="Télécharger la session en JSON"
                        onClick={() => emitAction({ action: 'download-session', sender: username })}
                    >
                        <Download size={14} /> Exporter
                    </button>
                    <button
                        className="wa-btn-danger"
                        title="Supprimer la session sauvegardée"
                        onClick={() => emitAction({ action: 'delete-session', sender: username })}
                    >
                        <Trash2 size={14} /> Effacer
                    </button>
                </div>
            </aside>

            {/* ZONE DE DISCUSSION PRINCIPALE */}
            <main className="wa-main">
                <header className="wa-header">
                    <div className="wa-user-chip">
                        <div className={`wa-avatar ${activeChat.type === 'broadcast' ? 'broadcast' : activeChat.type === 'group' ? 'group' : ''}`}>
                            {activeChat.type === 'broadcast' ? (
                                <Globe size={20} />
                            ) : activeChat.type === 'group' ? (
                                activeGroupObj?.visibility === 'private' ? <Lock size={18} /> : <Users size={18} />
                            ) : (
                                getInitials(activeChat.id)
                            )}
                        </div>
                        <div>
                            <div className="wa-chat-name">
                                {activeChat.type === 'broadcast'
                                    ? '# Général (Broadcast)'
                                    : activeChat.type === 'group'
                                        ? `#${activeChat.id}`
                                        : activeChat.id}
                            </div>
                            <div className="wa-chat-sub">
                                {activeChat.type === 'broadcast'
                                    ? `${onlineUsers.length} utilisateur(s) connecté(s)`
                                    : activeChat.type === 'group'
                                        ? `Groupe ${activeGroupObj?.visibility || 'public'} · ${activeGroupObj?.membersCount || 1} membre(s)`
                                        : 'Discussion privée chiffrée par session Socket.IO'}
                            </div>
                        </div>
                    </div>

                    {activeChat.type === 'group' && (
                        <button
                            className={`wa-icon-btn ${showGroupDrawer ? 'active' : ''}`}
                            title="Infos et modération du groupe"
                            onClick={openGroupInfo}
                        >
                            <Info size={20} />
                        </button>
                    )}
                </header>

                {/* Bulles de messages */}
                <div className="wa-messages">
                    {activeMessages.length === 0 && (
                        <div className="wa-msg-row sys">
                            <div className="wa-system-pill">
                                Aucun message dans cette conversation. Envoyez le premier !
                            </div>
                        </div>
                    )}

                    {activeMessages.map((m) => {
                        if (m.kind === 'system') {
                            return (
                                <div key={m.id} className="wa-msg-row sys">
                                    <div className="wa-system-pill">{m.msg}</div>
                                </div>
                            );
                        }
                        const isOut = m.sender === username;
                        return (
                            <div key={m.id} className={`wa-msg-row ${isOut ? 'out' : 'in'}`}>
                                <div className={`wa-bubble ${isOut ? 'out' : 'in'}`}>
                                    {!isOut && activeChat.type !== 'private' && (
                                        <div className="wa-bubble-sender" style={{ color: getSenderColor(m.sender) }}>
                                            {m.sender}
                                        </div>
                                    )}
                                    <div className="wa-bubble-text">{m.msg}</div>
                                    <div className="wa-bubble-meta">
                                        <span>{formatTime(m.timestamp)}</span>
                                        {isOut && <CheckCheck size={14} color="#53bdeb" />}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                    <div ref={messagesEndRef} />
                </div>

                {/* Zone de saisie */}
                <form className="wa-composer" onSubmit={handleSendMessage}>
                    <input
                        type="text"
                        placeholder={
                            activeChat.type === 'broadcast'
                                ? 'Écrire un message à tous...'
                                : activeChat.type === 'group'
                                    ? `Écrire dans #${activeChat.id}...`
                                    : `Écrire un message privé à ${activeChat.id}...`
                        }
                        value={messageText}
                        onChange={(e) => setMessageText(e.target.value)}
                    />
                    <button type="submit" className="wa-send-btn" title="Envoyer">
                        <Send size={19} />
                    </button>
                </form>
            </main>

            {/* PANNEAU LATÉRAL DROIT : INFOS & MODÉRATION DE GROUPE */}
            {showGroupDrawer && activeChat.type === 'group' && (
                <aside className="wa-drawer">
                    <header className="wa-header">
                        <span className="wa-chat-name">Infos du groupe</span>
                        <button className="wa-icon-btn" onClick={() => setShowGroupDrawer(false)}>
                            <X size={18} />
                        </button>
                    </header>

                    <div className="wa-drawer-section">
                        <h4>Membres ({groupMembers.length})</h4>
                        {groupMembers.map((m) => (
                            <div key={m} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                                <span>{m}</span>
                                {m === groupOwner && <span className="wa-badge green">Admin</span>}
                            </div>
                        ))}
                    </div>

                    <div className="wa-drawer-section">
                        <h4>Inviter / Modérer</h4>
                        <input
                            className="wa-input"
                            type="text"
                            placeholder="Pseudo cible..."
                            value={targetUser}
                            onChange={(e) => setTargetUser(e.target.value)}
                        />
                        <input
                            className="wa-input"
                            type="text"
                            placeholder="Raison (kick / ban)..."
                            value={modReason}
                            onChange={(e) => setModReason(e.target.value)}
                        />
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                            <button
                                className="wa-btn-secondary"
                                onClick={() => {
                                    if (!targetUser.trim()) return addToast('Indiquez un pseudo', 'error');
                                    emitAction({ action: 'invite', sender: username, group: activeChat.id, dest: targetUser.trim() });
                                }}
                            >
                                <UserPlus size={14} /> Inviter
                            </button>
                            <button
                                className="wa-btn-secondary"
                                onClick={() => {
                                    if (!targetUser.trim()) return addToast('Indiquez un pseudo', 'error');
                                    emitAction({ action: 'kick', sender: username, group: activeChat.id, dest: targetUser.trim(), reason: modReason || 'Exclu' });
                                }}
                            >
                                Kick
                            </button>
                            <button
                                className="wa-btn-danger"
                                onClick={() => {
                                    if (!targetUser.trim()) return addToast('Indiquez un pseudo', 'error');
                                    emitAction({ action: 'ban', sender: username, group: activeChat.id, dest: targetUser.trim(), reason: modReason || 'Banni' });
                                }}
                            >
                                <ShieldAlert size={14} /> Ban
                            </button>
                            <button
                                className="wa-btn-secondary"
                                onClick={() => {
                                    if (!targetUser.trim()) return addToast('Indiquez un pseudo', 'error');
                                    emitAction({ action: 'unban', sender: username, group: activeChat.id, dest: targetUser.trim() });
                                }}
                            >
                                Unban
                            </button>
                        </div>
                    </div>

                    <div className="wa-drawer-section">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h4>Évènements ({groupStates.length})</h4>
                            <button
                                className="wa-icon-btn"
                                title="Actualiser"
                                onClick={() => {
                                    emitAction({ action: 'members', sender: username, group: activeChat.id });
                                    emitAction({ action: 'states', sender: username, group: activeChat.id });
                                }}
                            >
                                <History size={15} />
                            </button>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', maxHeight: '180px', overflowY: 'auto' }}>
                            {groupStates.map((st, idx) => (
                                <div key={idx} style={{ fontSize: '0.78rem', color: 'var(--wa-muted)' }}>
                                    • <strong>{st.event}</strong> : {st.details}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="wa-drawer-section">
                        <button
                            className="wa-btn-danger"
                            onClick={() => emitAction({ action: 'leave', sender: username, group: activeChat.id })}
                        >
                            Quitter #{activeChat.id}
                        </button>
                    </div>
                </aside>
            )}

            {/* MODALE CRÉATION DE GROUPE */}
            {showNewGroupModal && (
                <div className="wa-modal-backdrop" onClick={() => setShowNewGroupModal(false)}>
                    <div className="wa-modal" onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h3>Nouveau groupe</h3>
                            <button className="wa-icon-btn" onClick={() => setShowNewGroupModal(false)}>
                                <X size={18} />
                            </button>
                        </div>
                        <form className="wa-form" onSubmit={handleCreateGroup}>
                            <div className="wa-field">
                                <label>Nom du groupe</label>
                                <input
                                    className="wa-input"
                                    type="text"
                                    placeholder="Ex: equipe-dev"
                                    value={newGroupName}
                                    onChange={(e) => setNewGroupName(e.target.value)}
                                    required
                                    autoFocus
                                />
                            </div>
                            <div className="wa-field">
                                <label>Visibilité</label>
                                <select
                                    className="wa-select"
                                    value={newGroupVis}
                                    onChange={(e) => setNewGroupVis(e.target.value)}
                                >
                                    <option value="public">Public (ouvert à tous)</option>
                                    <option value="private">Privé (sur invitation uniquement)</option>
                                </select>
                            </div>
                            <button type="submit" className="wa-btn-primary">
                                Créer le groupe
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* TOASTS */}
            <div className="wa-toasts">
                {toasts.map((t) => (
                    <div key={t.id} className={`wa-toast ${t.type}`}>
                        {t.text}
                    </div>
                ))}
            </div>
        </div>
    );
}
