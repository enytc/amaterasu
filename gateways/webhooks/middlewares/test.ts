// Application imports
import { Context } from '@framework/interfaces/context';

// Module imports
import { Context as RequestContext } from 'hono';

export default async function TestMiddleware(context: Context, _requestContext: RequestContext, next: () => Promise<void>): Promise<void> {
  context.logger.info('TestMiddleware executed');

  await next();
}
