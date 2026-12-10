const { expect } = require('chai');
const sinon = require('sinon');
const net = require('net');
const EventEmitter = require('events');

// Désactiver les logs de debug pendant les tests
process.env.DEBUG = '';

// Mock readline
const readline = require('readline');
const readlineStub = {
  question: () => {},
  on: (event, cb) => {
    if (event === 'line') {
      process.nextTick(() => cb('q;')); // Simuler la commande de déconnexion
    }
  },
  close: () => {}
};
sinon.stub(readline, 'createInterface').returns(readlineStub);

// Mock process.stdout
process.stdout.write = () => {};

// Mock net.connect
const mockSocket = new EventEmitter();
mockSocket.write = sinon.stub().callsFake((data, cb) => {
  if (cb) process.nextTick(cb);
  return true;
});
mockSocket.end = () => {};
mockSocket.setEncoding = () => {};

// Remplacer net.connect par notre mock
sinon.stub(net, 'connect').returns(mockSocket);

// Désactiver les timeouts pour les tests
sinon.stub(global, 'setTimeout');
sinon.stub(global, 'setInterval');

// Charger le client après les mocks
let client;
beforeEach(() => {
  // Nettoyer le cache du module pour recharger le client à chaque test
  delete require.cache[require.resolve('../../../client/client2')];
  // Empêcher le client de démarrer en mode interactif
  process.argv = ['node', 'client2.js', '--name', 'test-user'];
  client = require('../../../client/client13');
});

afterEach(() => {
  // Nettoyer les mocks après chaque test
  sinon.resetHistory();
  // Simuler la fin de la connexion
  mockSocket.emit('close');
  // Réinitialiser les arguments du processus
  process.argv = [];
});

describe('Client', function() {
  this.timeout(2000); // Augmenter le timeout pour les tests

  it('should connect to the server', () => {
    expect(net.connect.calledOnce).to.be.true;
    expect(net.connect.firstCall.args[0]).to.deep.equal({
      host: '127.0.0.1',
      port: 8081
    });
  });

  it('should send client-hello on connection', () => {
    // Simuler la connexion
    mockSocket.emit('connect');
    
    expect(mockSocket.write.calledOnce).to.be.true;
    const message = JSON.parse(mockSocket.write.firstCall.args[0]);
    expect(message).to.include({
      action: 'client-hello',
      username: 'test-user'
    });
  });

  it('should handle incoming messages', (done) => {
    // Simuler un message du serveur
    const testMessage = {
      type: 'message',
      content: 'Test message',
      sender: 'TestUser'
    };
    
    // Simuler la réception de données
    mockSocket.emit('data', JSON.stringify(testMessage) + '\n');
    
    // Donner un peu de temps pour le traitement
    setTimeout(() => {
      done();
    }, 100);
  });

  it('should handle connection errors', (done) => {
    const error = new Error('Connection error');
    mockSocket.emit('error', error);
    // Le test passera si aucune exception n'est levée
    setTimeout(done, 100);
  });

  it('should handle connection close', (done) => {
    mockSocket.emit('close');
    // Le test passera si aucune exception n'est levée
    setTimeout(done, 100);
  });
});