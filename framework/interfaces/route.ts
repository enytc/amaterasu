// Application imports
import { Context } from '@framework/interfaces/context'; // Import the central application context to provide dependency injection to the route handler.

// Module imports
import { Context as RequestContext } from 'hono'; // Import Hono's specific request context for low-level HTTP manipulation (params, query, body, etc.).

/**
 * IRoute Interface
 *
 * Defines the formal contract for a RESTful endpoint (Route) within the ecosystem.
 *
 * HOW IT WORKS:
 * 1. Routes are defined as modular classes or objects implementing this interface.
 * 2. The `RestServer` (Hono-based) iterates over these definitions to register them with the router.
 * 3. Before execution, the server applies the specified `useMiddlewares`.
 * 4. The `handler` is executed with both the ecosystem's `Context` and the transport's `RequestContext`.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Declarative Routing:** Keeps routing logic out of the server core, allowing domains to define their own endpoints in a decoupled manner.
 * 2. **Double Context:** By passing both `Context` and `RequestContext`, we provide a clean separation between business logic dependencies and HTTP-specific logic.
 * 3. **Observability:** Centralizing the route interface allows the framework to automatically generate API documentation and telemetries.
 */
export interface IRoute {
  /**
   * The HTTP Method (e.g., 'GET', 'POST', 'PUT', 'DELETE').
   * WHY: Standardizes the operation type against the URL path.
   */
  readonly method: string;

  /**
   * The URL segment for this specific endpoint (e.g., '/users', '/webhooks/stripe').
   * WHY: Defines the entry point for the client request.
   */
  readonly path: string;

  /**
   * List of middleware modules (file paths or identifiers) to apply.
   * WHY: Allows for fine-grained application of security (JWS), validation, or logging per route.
   */
  readonly useMiddlewares: Array<string>;

  /**
   * List of Avro schemas this route might use (e.g., if it publishes events to Kafka).
   * WHY: Ensures all required data contracts are pre-registered with the Schema Registry on startup.
   */
  readonly useSchemas: Array<string>;

  /**
   * The core request handler logic.
   *
   * @param context The application's dependency injection container.
   * @param requestContext Hono's specific context for handling the HTTP lifecycle.
   * @returns A promise resolving to a standard Web Fetch `Response` object.
   * WHY: Decouples the request processing from the response generation, prioritizing the Fetch API standard.
   */
  handler(context: Context, requestContext: RequestContext): Promise<Response>;
}
