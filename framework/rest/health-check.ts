// Module imports
import { Context as RequestContext } from 'hono';

/**
 * Route handler for the REST server health check.
 *
 * @param c - The hono context object.
 * @returns The JSON response.
 */
export async function getHealthStatus(c: RequestContext) {
  return c.json(
    {
      inMemoryDb: true,
      messageProcessing: true,
    },
    200,
  );
}
