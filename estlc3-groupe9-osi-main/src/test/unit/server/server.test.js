// test/unit/server/server.test.js
const { expect } = require('chai');
const sinon = require('sinon');
const net = require('net');
const {server} = require('../../../server/server2');

describe('Server', () => {
  let testServer;
  let client;

  before((done) => {
    // Démarrer le serveur de test
    testServer = net.createServer();
    // Configurez votre serveur de test ici
    testServer.listen(8081, '127.0.0.1', done);
  });

  after((done) => {
    // Nettoyer après les tests
    testServer.close(done);
  });

  afterEach(() => {
    // Fermer la connexion du client après chaque test
    if (client) client.destroy();
  });

  it('should accept a new connection', (done) => {
    client = net.connect({ port: 8081 }, () => {
      expect(client.connecting).to.be.false;
      done();
    });
  });

  // Ajoutez plus de tests pour les fonctionnalités du serveur...
});