const crypto = require('crypto');

const CURVE = 'prime256v1';
const ALGORITHM = 'aes-256-cbc';
const IV_LENGTH = 16;

/**
 * Crée une paire de clés ECDH (publique/privée).
 */
function createKeyPair() {
    const ecdh = crypto.createECDH(CURVE);
    const publicKey = ecdh.generateKeys('hex');
    return { ecdh, publicKey };
}

/**
 * Calcule le secret partagé (32 octets via SHA-256) à partir de la clé publique distante.
 */
function deriveSharedKey(ecdh, otherPublicKeyHex) {
    const rawSecret = ecdh.computeSecret(otherPublicKeyHex, 'hex');
    return crypto.createHash('sha256').update(rawSecret).digest();
}

/**
 * Chiffre un objet JSON ou une chaîne avec AES-256-CBC et un IV aléatoire.
 */
function encryptPayload(data, sharedKey) {
    const plaintext = typeof data === 'string' ? data : JSON.stringify(data);
    const iv = crypto.randomBytes(IV_LENGTH);
    const cipher = crypto.createCipheriv(ALGORITHM, sharedKey, iv);
    let encrypted = cipher.update(plaintext, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return {
        encrypted: true,
        iv: iv.toString('hex'),
        payload: encrypted
    };
}

/**
 * Déchiffre un payload AES-256-CBC avec son IV et retourne l'objet JSON parsé.
 */
function decryptPayload(envelope, sharedKey) {
    const iv = Buffer.from(envelope.iv, 'hex');
    const decipher = crypto.createDecipheriv(ALGORITHM, sharedKey, iv);
    let decrypted = decipher.update(envelope.payload, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return JSON.parse(decrypted);
}

module.exports = {
    CURVE,
    ALGORITHM,
    createKeyPair,
    deriveSharedKey,
    encryptPayload,
    decryptPayload
};
