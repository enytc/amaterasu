// Application imports
import { UserValidation } from '@domains/account/user/validations/user';
import { validateInput, ValidatorMode } from '@framework/dependencies/validator';
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql';

export default class TestQueryResolver implements IQueryResolver {
  public readonly name = 'test';
  public readonly useSchemas = ['domains.communications.email.schemas.sender'];

  resolve: IResolverParams = (_parent, _args, contextValue, _info) => {
    contextValue?.context.logger.info('Test mutation executed');

    const inputData = validateInput(ValidatorMode.GraphQL, UserValidation, { username: 'test' });

    contextValue?.context.logger.info({ inputData }, 'Input data validated');

    return contextValue?.context.pubSub?.publish('TEST', { test: { message: 'Test mutation executed successfully' } }).then(() => {
      return { message: 'Test mutation executed successfully' };
    });
  };
}
