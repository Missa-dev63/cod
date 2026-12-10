// test/unit/shared/messageBuilder.test.js
const { expect } = require('chai');
const messageBuilder = require('../../../src/shared/messageBuilder');
const { MESSAGE_TYPES, NOTIFICATION_EVENTS } = require('../../../src/shared/constants');

describe('Message Builder', () => {
  describe('createNotification', () => {
    it('should create a valid notification message', () => {
      const message = messageBuilder.createNotification(
        NOTIFICATION_EVENTS.WELCOME,
        'Bienvenue!',
        ['user1', 'user2']
      );

      expect(message).to.have.property('type', MESSAGE_TYPES.NOTIFICATION);
      expect(message).to.have.property('event', NOTIFICATION_EVENTS.WELCOME);
      expect(message).to.have.property('message', 'Bienvenue!');
      expect(message).to.have.property('usersOnline').that.deep.equals(['user1', 'user2']);
      expect(message).to.have.property('timestamp').that.is.a('string');
    });
  });

  // Ajoutez des tests pour les autres méthodes...
});