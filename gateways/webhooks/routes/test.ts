// Application imports
import { Context } from '@framework/interfaces/context';
import { IRoute } from '@framework/interfaces/route';

// Module imports
import { Context as RequestContext } from 'hono';

export default class TestRoute implements IRoute {
  public readonly method: string = 'GET';
  public readonly path: string = '/test';
  public readonly useMiddlewares: Array<string> = ['gateways/webhooks/middlewares/test'];
  public readonly useSchemas: Array<string> = ['domains.communications.email.schemas.sender'];

  public async handler(_context: Context, requestContext: RequestContext): Promise<Response> {
    return requestContext.json({ message: 'Hello from TestRoute!' });
  }
}
