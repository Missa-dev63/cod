# Rapport & Spécification — TD4 & TD5

## 1. Spécification des messages de réponse (TD4)

Tous les échanges sont au format JSON (une ligne par message sur TCP, chiffrée en AES-256-CBC après l'échange ECDH).

| Action client | Action réponse serveur | Format de réponse |
|---|---|---|
| `cgroupe` | `cgroupe-response` | `{ "type": "group", "action": "cgroupe-response", "status": "ok", "group": "wob", "message": "..." }` |
| `join` | `join-response` | `{ "type": "group", "action": "join-response", "status": "ok", "group": "wob", "message": "..." }` |
| `gbroadcast` | `gbroadcast` / `gbroadcast-response` | `{ "type": "group", "action": "gbroadcast", "group": "wob", "sender": "alice", "msg": "hello", "timestamp": "..." }` |
| `members` | `members-response` | `{ "type": "group", "action": "members-response", "group": "wob", "owner": "alice", "members": ["alice", "bob"] }` |
| `msgs` | `msgs-response` | `{ "type": "group", "action": "msgs-response", "group": "wob", "messages": [...] }` |
| `groups` | `groups-response` | `{ "type": "group", "action": "groups-response", "groups": [{ "name": "wob", "owner": "alice", "membersCount": 2 }] }` |
| `leave` | `leave-response` | `{ "type": "group", "action": "leave-response", "status": "ok", "group": "wob", "message": "..." }` |
| `invite` | `invite-response` / `group-invitation` | `{ "type": "group", "action": "group-invitation", "group": "wob", "sender": "alice", "message": "..." }` |
| `kick` | `kick-response` / `group-kicked` | `{ "type": "group", "action": "group-kicked", "group": "wob", "reason": "...", "message": "..." }` |
| `ban` | `ban-response` / `group-banned` | `{ "type": "group", "action": "group-banned", "group": "wob", "reason": "...", "message": "..." }` |
| `unban` | `unban-response` | `{ "type": "group", "action": "unban-response", "status": "ok", "group": "wob", "dest": "bob" }` |
| `states` | `states-response` | `{ "type": "group", "action": "states-response", "group": "wob", "states": [{ "event": "...", "details": "...", "timestamp": "..." }] }` |

## 2. Authentification & Chiffrement (TD5)

1. **Échange de clés ECDH (`prime256v1`)** :
   - Client → Serveur : `{ "action": "ecdh-init", "publicKey": "<hex>" }`
   - Serveur → Client : `{ "type": "security", "action": "ecdh-ready", "publicKey": "<hex>" }`
   - Les deux parties dérivent la même clé AES-256 via `SHA-256(ecdh.computeSecret(otherPublicKey))`.
2. **Chiffrement symétrique `aes-256-cbc` avec IV aléatoire (16 octets)** :
   - Chaque message suivant est encapsulé dans `{ "encrypted": true, "iv": "<hex>", "payload": "<hex>" }`.
3. **Authentification SQLite3 + `bcrypt`** :
   - Client → Serveur (chiffré) : `{ "action": "client-auth", "username": "theo", "password": "..." }`
   - Les mots de passe sont hachés avec `bcrypt` (10 tours de salage) et stockés dans `chat_td5.sqlite`.

## 3. Question 3 — Cette sécurité suffit-elle contre Max ?

**Non.** Bien que le couple **ECDH + AES-256-CBC** protège efficacement contre une écoute passive (*eavesdropping*), il reste vulnérable à une attaque de type **Homme du Milieu (Man-in-the-Middle / MITM)** :

- Lors de l'échange initial (`ecdh-init` / `ecdh-ready`), **Max** peut intercepter les clés publiques, se faire passer pour le serveur auprès de Théo et pour Théo auprès du serveur, établir deux secrets partagés distincts, puis déchiffrer, lire et rechiffrer tous les messages de façon transparente.
- De plus, `aes-256-cbc` seul garantit la confidentialité mais pas l'intégrité/authenticité des paquets (vulnérable aux attaques par modification de texte chiffré ou oracle de padding).

### Solutions recommandées :
1. **Authentifier l'échange de clés avec des certificats numériques (PKI / X.509)** signés par une Autorité de Certification (CA) de confiance — c'est précisément ce qu'apporte **TLS (TLS 1.3)** (`tls.createServer` / `tls.connect` en Node.js).
2. **Utiliser un chiffrement authentifié (AEAD)** comme **`aes-256-gcm`** (ou HMAC-SHA256 en Encrypt-then-MAC) afin de garantir à la fois la confidentialité et l'intégrité de chaque message.
