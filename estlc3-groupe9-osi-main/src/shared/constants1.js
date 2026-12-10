// src/shared/constants.js
module.exports = {
    ACTIONS: {
        CLIENT: {
            HELLO: 'client-hello',
            SEND: 'client-send',
            BROADCAST: 'client-broadcast',
            LIST: 'client-list-clients',
            QUIT: 'client-quit',
            AUTH: 'client-auth'
        },
        SERVER: {
            HELLO: 'server-hello',
            MESSAGE: 'server-message',
            NOTIFICATION: 'server-notification',
            CLIENT_LIST: 'server-client-list',
            AUTH_SUCCESS: 'server-auth-success',
            AUTH_FAILED: 'server-auth-failed'
        }
    },
    MESSAGE_TYPES: {
        TEXT: 'text',
        NOTIFICATION: 'notification',
        SYSTEM: 'system'
    }
};