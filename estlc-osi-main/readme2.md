# Rapport de Développement d'une Application de Chat en Temps Réel

## Introduction
En tant que développeur débutant, j'ai entrepris de créer ma première application de chat en temps réel en suivant les étapes décrites dans le TD3. Ce projet m'a permis de découvrir les concepts de programmation réseau, la gestion des connexions client-serveur et la manipulation de données en temps réel.

## Spécification des messages échangés

### Format général
Tous les messages sont des objets JSON terminés par un saut de ligne (\n). Chaque message contient :
- type : Type du message
- timestamp : Horodatage ISO 8601
- action : Action demandée (pour les requêtes client)

### Messages du client vers le serveur

#### Connexion (HELLO)
json
{
  "action": "client-hello",
  "username": "nom_utilisateur",
  "timestamp": "2025-12-12T06:00:00.000Z"
}


#### Envoi de message (BROADCAST)
json
{
  "action": "client-broadcast",
  "content": "Message pour tout le monde",
  "timestamp": "2025-12-12T06:01:00.000Z"
}


#### Message privé (SEND)
json
{
  "action": "client-send",
  "recipient": "destinataire",
  "content": "Message privé",
  "timestamp": "2025-12-12T06:02:00.000Z"
}


#### Demande de liste des utilisateurs (LIST)
json
{
  "action": "client-list",
  "timestamp": "2025-12-12T06:03:00.000Z"
}


### Messages du serveur vers le client

#### Notification (connexion/déconnexion)
json
{
  "type": "notification",
  "event": "user-joined",
  "message": "Nouvel utilisateur connecté: Alice",
  "usersOnline": ["Alice", "Bob"],
  "timestamp": "2025-12-12T12:00:01.000Z"
}


#### Message public
json
{
  "type": "message",
  "sender": "Alice",
  "content": "Bonjour tout le monde !",
  "timestamp": "2025-12-12T12:01:00.000Z"
}


#### Message privé
json
{
  "type": "private",
  "from": "Alice",
  "to": "Bob",
  "content": "Salut Bob, comment ça va ?",
  "timestamp": "2025-12-12T12:02:00.000Z"
}


#### Liste des utilisateurs
json
{
  "type": "user-list",
  "users": ["Alice", "Bob"],
  "timestamp": "2025-12-12T12:03:00.000Z"
}


#### Message d'erreur
json
{
  "type": "error",
  "message": "Destinataire inconnu",
  "timestamp": "2025-12-12T12:04:00.000Z"
}


## Étape 1 : Configuration Initiale
J'ai commencé par mettre en place la structure de base du projet :
- Création d'un serveur Node.js avec le module **net**
- Mise en place d'un client de base
- Configuration de la gestion des arguments en ligne de commande avec **yargs**

## Étape 2 : Gestion des Connexions
J'ai implémenté :
- La connexion des clients au serveur
- L'envoi d'un message de bienvenue
- L'affichage des notifications de connexion/déconnexion

## Étape 3 : Communication de Base
J'ai ajouté :
- L'envoi de messages à tous les utilisateurs connectés
- La réception et l'affichage des messages
- La gestion des déconnexions propres

## Étape 4 : Notifications
J'ai implémenté un système de notifications pour :
- L'arrivée de nouveaux utilisateurs
- Le départ des utilisateurs
- Les messages système
- Les erreurs

## Étape 5 : Modularisation
J'ai structuré le code en modules :
- [constants.js](cci:7://file:///c:/Users/blackvostro/estlc-osi/src/shared/constants.js:0:0-0:0) : Contient les constantes partagées
- [messageBuilder.js](cci:7://file:///c:/Users/blackvostro/estlc-osi/src/shared/messageBuilder.js:0:0-0:0) : Gère la création des différents types de messages
- [commands.js](cci:7://file:///c:/Users/blackvostro/estlc-osi/src/shared/commands.js:0:0-0:0) : Gère le traitement des commandes

## Étape 6 : Commandes Avancées
J'ai ajouté des commandes utiles :
- /users : Affiche la liste des utilisateurs connectés
- /msg : Permet d'envoyer des messages privés
- ls : Affiche la liste des commandes disponibles

## Défis Rencontrés
1. **Gestion des connexions simultanées** : J'ai dû apprendre à gérer plusieurs clients connectés en même temps.
2. **Format des messages** : J'ai rencontré des difficultés avec le format JSON des messages, surtout pour les messages multilignes.
3. **Synchronisation** : Assurer que les messages arrivent dans le bon ordre a été un défi intéressant.

## Fonctionnalités Implémentées
- [x] Connexion avec pseudo
- [x] Chat en temps réel
- [x] Messages privés
- [x] Liste des utilisateurs en ligne
- [x] Notifications d'événements
- [x] Gestion des erreurs

## Améliorations Possibles
1. Ajouter des salles de discussion
2. Implémenter des emojis
3. Ajouter la possibilité d'envoyer des fichiers
4. Améliorer l'interface utilisateur
5. Ajouter un système d'authentification

## Conclusion
Ce projet a été une excellente introduction à la programmation réseau et au développement d'applications en temps réel. J'ai appris à gérer les connexions client-serveur, à structurer du code modulaire et à déboguer des problèmes de communication réseau. C'était très satisfaisant de voir mon application de chat prendre vie et fonctionner avec plusieurs utilisateurs connectés simultanément.

## Commandes Utiles
- Pour démarrer le serveur : node src/server/server2.js
- Pour lancer un client : node src/client/client2.js --name VotrePseudo
- Commandes disponibles :
  - message: Envoyer un message à tous
  - /users : Voir les utilisateurs connectés
  - /msg pseudo message : Envoyer un message privé
  - q ou q; : Quitter