// Application imports
import { Context } from '@framework/interfaces/context';

// Module imports
import { Context as RequestContext } from 'hono';

export interface IRoute {
  readonly method: string;
  readonly path: string;
  readonly useMiddlewares: Array<string>;
  readonly useSchemas: Array<string>;
  handler(context: Context, requestContext: RequestContext): Promise<Response>;
}
