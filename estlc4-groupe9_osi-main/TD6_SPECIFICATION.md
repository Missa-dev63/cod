# TD6 — Spécification du protocole & Schéma de base de données

## 1. Spécification des messages (JSON sur Socket.IO)

Tous les messages clients sont émis sur l'évènement Socket.IO `send`, et toutes les réponses serveur sur l'évènement `message`.

### 1.1 Connexion & Messagerie de base

| Action | Client → Serveur (`send`) | Serveur → Client (`message`) |
|---|---|---|
| Connexion | `{ "action": "client-hello", "sender": "alice", "password": "..." }` | `{ "action": "server-hello-response", "event": "user.connected", "username": "alice", "users": [...], "groups": [...], "session": {...} }` |
| Broadcast | `{ "action": "client-broadcast", "sender": "alice", "msg": "hello" }` | `{ "action": "server-broadcast", "event": "user.broadcast", "sender": "alice", "msg": "hello", "timestamp": "..." }` |
| Message privé | `{ "action": "client-send", "sender": "alice", "dest": "bob", "msg": "salut" }` | `{ "action": "server-private", "event": "user.private", "sender": "alice", "dest": "bob", "msg": "salut", "timestamp": "..." }` |
| Liste clients | `{ "action": "client-list-clients", "sender": "alice" }` | `{ "action": "server-list-response", "event": "user.list", "users": ["alice", "bob"] }` |
| Quitter | `{ "action": "client-quit", "sender": "alice" }` | `{ "action": "server-quit-response", "event": "user.quitOk", "msg": "..." }` |
| Notifications | — | `{ "action": "server-notify-join" \| "server-notify-leave", "sender": "alice", "msg": "...", "users": [...] }` |

### 1.2 Groupes publics & privés + Invitations (PART I.1)

| Commande | Client → Serveur (`send`) | Serveur → Client (`message`) |
|---|---|---|
| Créer un groupe | `{ "action": "cgroupe", "sender": "alice", "group": "vip", "visibility": "private" \| "public" }` | `{ "action": "server-cgroupe-response", "status": "ok", "group": "vip", "visibility": "private", "groups": [...] }` |
| Inviter un utilisateur | `{ "action": "invite", "sender": "alice", "group": "vip", "dest": "bob" }` | Au destinataire : `{ "action": "server-group-invitation", "sender": "alice", "group": "vip", "visibility": "private", "msg": "..." }`<br>À l'émetteur : `{ "action": "server-invite-response", "status": "ok", "group": "vip", "dest": "bob" }` |
| Rejoindre un groupe | `{ "action": "join", "sender": "bob", "group": "vip" }` | Succès : `{ "action": "server-join-response", "status": "ok", "group": "vip", "messages": [...], "groups": [...] }`<br>Si privé sans invitation : `{ "action": "server-error", "event": "error.group.inviteRequired", "msg": "..." }` |
| Diffuser au groupe | `{ "action": "gbroadcast", "sender": "alice", "group": "vip", "msg": "hello" }` | `{ "action": "server-gbroadcast", "group": "vip", "sender": "alice", "msg": "hello", "timestamp": "..." }` |
| Lister les groupes | `{ "action": "groups", "sender": "alice" }` | `{ "action": "server-groups-response", "groups": [{ "name": "vip", "owner": "alice", "visibility": "private", "membersCount": 2, "isMember": 1, "isInvited": 0 }] }` |
| Membres / Historique / États | `members`, `msgs`, `states` | `server-members-response`, `server-msgs-response`, `server-states-response` |
| Quitter / Kick / Ban / Unban | `leave`, `kick`, `ban`, `unban` | `server-leave-response`, `server-kick-response`, `server-ban-response`, `server-unban-response` |

### 1.3 Gestion de session (PART I.4)

| Commande | Client → Serveur (`send`) | Serveur → Client (`message`) |
|---|---|---|
| Sauvegarder | `{ "action": "save-session", "sender": "alice" }` | `{ "action": "server-session-saved", "status": "ok", "savedAt": "...", "msg": "..." }` |
| Télécharger | `{ "action": "download-session", "sender": "alice" }` | `{ "action": "server-session-download", "status": "ok", "session": { "username": "alice", "groups": [...], "invitations": [...], "messages": [...] } }` |
| Supprimer | `{ "action": "delete-session", "sender": "alice" }` | `{ "action": "server-session-deleted", "status": "ok", "msg": "..." }` |

---

## 2. Schéma de la base de données SQLite (`chat_td6.sqlite`) (PART I.2 & I.3)

```mermaid
erDiagram
    users {
        INTEGER id PK
        TEXT username UK
        TEXT password_hash
        DATETIME created_at
    }
    groups {
        INTEGER id PK
        TEXT name UK
        TEXT owner
        TEXT visibility
        DATETIME created_at
    }
    group_members {
        TEXT group_name PK,FK
        TEXT username PK
        DATETIME joined_at
    }
    group_invitations {
        TEXT group_name PK,FK
        TEXT username PK
        TEXT invited_by
        DATETIME created_at
    }
    group_bans {
        TEXT group_name PK,FK
        TEXT username PK
        TEXT reason
        TEXT banned_by
        DATETIME created_at
    }
    messages {
        INTEGER id PK
        TEXT sender
        TEXT recipient
        TEXT group_name
        TEXT content
        TEXT msg_type
        DATETIME created_at
    }
    group_events {
        INTEGER id PK
        TEXT group_name FK
        TEXT event_type
        TEXT actor
        TEXT target
        TEXT details
        DATETIME created_at
    }
    user_sessions {
        TEXT username PK
        TEXT session_json
        DATETIME updated_at
    }

    groups ||--o{ group_members : has
    groups ||--o{ group_invitations : has
    groups ||--o{ group_bans : has
    groups ||--o{ group_events : records
```
