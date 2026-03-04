// Application imports
import { Context } from '@framework/interfaces/context';

// Module imports
import { Context as RequestContext } from 'hono';

/**
 * IRoute Interface
 *
 * Defines the contract for a REST endpoint (Route) in the Hono-based server.
 * Allows for modular, declarative route definitions.
 */
export interface IRoute {
  /**
   * HTTP Method (GET, POST, etc.).
   */
  readonly method: string;

  /**
   * The URL path (e.g., '/users', '/webhooks/kyc').
   */
  readonly path: string;

  /**
   * List of middleware modules to apply to this route.
   * Path should be relative to the project root or use aliases.
   */
  readonly useMiddlewares: Array<string>;

  /**
   * List of Kafka schemas this route might use (e.g., if it publishes events).
   */
  readonly useSchemas: Array<string>;

  /**
   * The request handler function.
   * @param context The application context (DI container).
   * @param requestContext The Hono request context (req/res helpers).
   * @returns A promise resolving to a Response object.
   */
  handler(context: Context, requestContext: RequestContext): Promise<Response>;
}
