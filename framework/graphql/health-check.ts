// Module imports
import { Request, Response } from 'express'; // Standard HTTP types for our health-check endpoint.

/**
 * getHealthStatus
 *
 * REST Health Check Handler for the GraphQL Gateway.
 *
 * HOW IT WORKS:
 * 1. Returns a simple JSON 200 OK status.
 * 2. Includes a timestamp and a dummy mapping of internal services.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Kubernetes Observability:** This endpoint is designed specifically for Liveness and Readiness probes.
 * 2. **Shallow Health Checks:** We intentionally keep this check "shallow" by not awaiting complex DB queries. This prevents a temporary DB latency spike from triggering a catastrophic cascade of container restarts.
 * 3. **Infrastructure Readiness:** Load balancers use this to determine if the node is capable of routing HTTP traffic before adding it to the pool.
 *
 * @param req - Incoming Express Request.
 * @param res - Outgoing Express Response.
 * @returns 200 OK with system status metadata.
 */
export function getHealthStatus(req: Request, res: Response): Response {
  // WHY: A structured JSON response facilitates machine parsing by monitoring agents (e.g., Prometheus/Datadog).
  return res.status(200).json({
    status: 'ok', // HOW: Hardcoded 'ok' for manual/shallow verification.
    timestamp: new Date().toISOString(), // WHY: Useful for detecting clock drift or frozen processes.
    services: {
      // Placeholder checks. In a production readiness probe, these would be linked to real health-check dependency results.
      database: true,
      inMemoryDb: true,
      messageProcessing: true,
    },
  });
}
