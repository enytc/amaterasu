// Application imports
import { getJWKS } from '@framework/helpers/jws'; // Import the JWS helper to retrieve the public key set in a standard JWKS format.

// Module imports
import { Request, Response } from 'express'; // Import Express types to define the standard middleware signature for the endpoint.

/**
 * Route handler to return the public keys in JWKS (JSON Web Key Set) format.
 *
 * HOW IT WORKS:
 * 1. It serves as a public endpoint (usually /.well-known/jwks.json).
 * 2. It calls the framework's internal JWS helper to get the current public key metadata.
 * 3. It returns the keys as a JSON response with a 200 status code.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Standards Compliance:** JWKS is the standard way for OIDC/Oauth2 clients and external gateways (like Traefik or AWS ALB) to verify tokens issued by this system.
 * 2. **Security:** Exposes only the public portion of the keys, enabling zero-trust verification without sharing sensitive private headers.
 *
 * @param _req - The express request object (unused, prefixed with underscore).
 * @param res - The express response object used to send the public key set.
 */
export async function getAuthKeys(_req: Request, res: Response) {
  try {
    // Fetch the JWKS object from the internal JWS manager.
    const jwks = await getJWKS();

    // Respond with the public keys.
    return res.status(200).json(jwks);
  } catch {
    // Return a 500 status if the keys couldn't be retrieved (e.g., config error).
    // WHY: Informs the caller that the identity provider is currently unavailable.
    return res.status(500).json({ error: 'Failed to retrieve public keys' });
  }
}
