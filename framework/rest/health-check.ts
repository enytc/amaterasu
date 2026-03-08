// Module imports
import { Context as RequestContext } from 'hono'; // Context object for handling HTTP requests and responses via the Hono framework.

/**
 * getHealthStatus
 *
 * Provides a shallow health indicator for the REST API Gateway.
 *
 * HOW IT WORKS:
 * 1. Returns a fixed 200 OK status with a JSON body indicating service readiness.
 * 2. Does not perform deep dependency checks (DB/Redis) to prevent cascading failures.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Availability:** Standard practice for Kubernetes/Load Balancer 'Liveness' probes to avoid killing an instance just because a downstream dependency is temporarily slow.
 * 2. **Performance:** Responds instantly without taxing system resources or databases.
 *
 * @param c - The Hono context object.
 * @returns A JSON response with status 200.
 */
export async function getHealthStatus(c: RequestContext) {
  return c.json(
    {
      inMemoryDb: true, // WHY: In this shallow check, we signal that the service process is up.
      messageProcessing: true,
    },
    200,
  );
}
