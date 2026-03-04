// Application imports
import { VaultImplementation } from '@domains/portfolio/vaults/implementations/vault'; // Business logic for vaults.
import { IQueryResolver, IResolverContext } from '@framework/interfaces/graphql'; // Interfaces for GraphQL resolvers.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode for implementations.

/**
 * GetVaultDetailsQueryResolver Class
 *
 * Exposes user vault information to the GraphQL API.
 * This resolver delegates the core logic to the Wallet domain implementation.
 */
export default class GetVaultDetailsQueryResolver implements IQueryResolver {
  /**
   * The field name in the Query type.
   */
  public readonly name: string = 'getVaultDetails';

  /**
   * Kafka schemas used by this query (none required for retrieval).
   */
  public readonly useSchemas: Array<string> = [];

  /**
   * Resolver execution logic.
   *
   * @param _parent Unused parent object.
   * @param _args Unused arguments.
   * @param contextValue GraphQL execution context.
   * @returns A promise resolving to the user's vault details or null.
   */
  public resolve(_parent: unknown, _args: unknown, contextValue: IResolverContext | undefined) {
    // Extract the application context from the GraphQL wrapper.
    const context = contextValue!.context;

    context.logger.debug('Fetching vault details...');

    // 1. Instantiate the Vault domain implementation.
    // We pass the GraphQL mode and the current context for dependency injection.
    const vaultImplementation = new VaultImplementation(ImplementationMode.GraphQL, context);

    // 2. Delegate the data retrieval to the domain implementation.
    // This method handles the database lookup and auth validation.
    return vaultImplementation.getVaultDetails();
  }
}
