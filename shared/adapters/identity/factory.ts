// Application imports
import { Context } from '@framework/interfaces/context';
import { IIdentityProvider } from '@shared/adapters/identity/interface';
import { DiditIdentityProvider } from '@shared/providers/didit/identity';

/**
 * createIdentityProvider Factory
 *
 * HOW IT WORKS:
 * Instantiates the correct Identity provider based on 'IDENTITY_PROVIDER' config.
 */
export const createIdentityProvider = (context: Context): IIdentityProvider => {
  const providerType = context.config.providers.adapters.identity;

  switch (providerType) {
    case 'didit':
      return new DiditIdentityProvider(context);

    default:
      throw new Error(`Unsupported Identity provider: ${providerType}`);
  }
};
