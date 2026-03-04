// Application imports
import { getJWKS } from '@framework/helpers/jws';

// Module imports
import { Request, Response } from 'express';

/**
 * Route handler to return the public keys in JWKS format.
 *
 * @param _req - The express request object.
 * @param res - The express response object.
 */
export async function getAuthKeys(_req: Request, res: Response) {
  try {
    const jwks = await getJWKS();
    return res.status(200).json(jwks);
  } catch {
    return res.status(500).json({ error: 'Failed to retrieve public keys' });
  }
}
