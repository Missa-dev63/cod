// test/unit/shared/constants.test.js
const { expect } = require('chai');
const constants = require('../../../src/shared/constants');

describe('Constants', () => {
  describe('MESSAGE_TYPES', () => {
    it('should have correct message types', () => {
      const { MESSAGE_TYPES } = constants;
      expect(MESSAGE_TYPES).to.have.property('NOTIFICATION', 'notification');
      expect(MESSAGE_TYPES).to.have.property('MESSAGE', 'message');
      expect(MESSAGE_TYPES).to.have.property('PRIVATE', 'private');
      expect(MESSAGE_TYPES).to.have.property('USER_LIST', 'user-list');
      expect(MESSAGE_TYPES).to.have.property('ERROR', 'error');
    });
  });

  // Ajoutez d'autres tests pour les autres constantes...
});