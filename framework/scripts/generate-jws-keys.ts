// Module imports
import * as crypto from 'crypto'; // Node.js native crypto module for high-security key pair generation.
import * as fs from 'fs'; // Node.js file system module for persisting the generated keys to disk.

/**
 * generateKeys
 *
 * Utility script for generating a compatible RSA key pair for the Amaterasu JWS system.
 *
 * HOW IT WORKS:
 * 1. Synchronously generates an RSA key pair with a 2048-bit modulus.
 * 2. Encodes the private key in PKCS#8 format and the public key in SPKI format (PEM).
 * 3. Logs the keys to the console for easy copying into '.env' files.
 * 4. Saves the raw PEM files to the local directory as a backup.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Security Compliance:** RSA 2048-bit with PKCS#8/SPKI is the project's agreed cryptographic standard for JWT signing ('RS256').
 * 2. **Developer Experience:** Automates the complex `openssl` commands into a single, type-safe TypeScript execution.
 */
function generateKeys(): void {
  // Generate the key pair. RS256 requires a minimum 2048-bit key.
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  console.log('\n======================================================');
  console.log('                 JWS KEYS GENERATOR                 ');
  console.log('======================================================\n');
  console.log('Copy the following multi-line values directly into your .env files:\n');

  // Format the keys as environment variable strings.
  const privateKeyString: string = 'JWS_PRIVATE_KEY="' + privateKey.trim() + '"\n';
  const publicKeyString: string = 'JWS_PUBLIC_KEY="' + publicKey.trim() + '"\n';

  // Persistence: Save to files for later reference or manual migration.
  fs.writeFileSync('jws-private-key.pem', privateKeyString);
  fs.writeFileSync('jws-public-key.pem', publicKeyString);

  console.log('✅ Keys generated and saved to "jws-private-key.pem" and "jws-public-key.pem"');
  console.log('Copy these multi-line values directly into your .env files.');
}

// WHY: Immediately execute the generator when the script is run.
generateKeys();
