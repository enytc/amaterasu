import * as crypto from 'crypto';
import * as fs from 'fs';

/**
 * Script to generate correctly formatted RSA 2048-bit keys for the JWS helper.
 * Outputs the keys in PKCS#8 format for the private key and SPKI for the public key.
 */
function generateKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  console.log('\n======================================================');
  console.log('                 JWS KEYS GENERATOR                 ');
  console.log('======================================================\n');
  console.log('Copy the following multi-line values directly into your .env files:\n');

  const privateKeyString = 'JWS_PRIVATE_KEY="' + privateKey.trim() + '"\n';
  const publicKeyString = 'JWS_PUBLIC_KEY="' + publicKey.trim() + '"\n';

  fs.writeFileSync('jws-private-key.pem', privateKeyString);
  fs.writeFileSync('jws-public-key.pem', publicKeyString);

  console.log('✅ Keys generated and saved to "jws-private-key.pem" and "jws-public-key.pem"');
  console.log('Copy these multi-line values directly into your .env files.');
}

generateKeys();
