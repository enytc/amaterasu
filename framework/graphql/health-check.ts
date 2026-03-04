// Module imports
import { Request, Response } from 'express';

/**
 * REST Health Check Handler for GraphQL Gateway
 *
 * HOW IT WORKS:
 * This function returns a simple JSON 200 OK response.
 * It is mounted at `/healthz` on the Express server.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Kubernetes Probes:** K8s uses Liveness and Readiness probes to manage pod lifecycle.
 *    A simple 200 OK indicates the HTTP server is up and accepting connections.
 * 2. **Deep vs. Shallow Checks:** This is a "shallow" check. It confirms the process is alive.
 *    For a "deep" check (DB connectivity, Redis status), we might expand this, but
 *    shallow checks are preferred for Liveness to prevent cascading restarts during
 *    transient infrastructure blips.
 * 3. **Load Balancers:** ALBs/ELBs use this to route traffic only to healthy instances.
 *
 * @param req - Express Request
 * @param res - Express Response
 */
export function getHealthStatus(req: Request, res: Response) {
  // Return a structured status.
  // In the future, this can be expanded to check critical dependencies if 'readiness' requires it.
  return res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    services: {
      database: true, // Placeholder for actual check
      inMemoryDb: true, // Placeholder for actual check
      messageProcessing: true, // Placeholder for actual check
    },
  });
}
