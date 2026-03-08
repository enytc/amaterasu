// Application imports
import { VaultImplementation } from '@domains/portfolio/vaults/implementations/vault'; // Business logic for investment vaults.
import { IQueryResolver, IResolverContext } from '@framework/interfaces/graphql'; // GraphQL resolver contracts.
import { ImplementationMode } from '@framework/interfaces/implementation'; // operational mode.

/**
 * GetVaultDetailsQueryResolver
 *
 * Exposes specific details about a user's investment vault.
 *
 * HOW IT WORKS:
 * Instantiates the 'VaultImplementation' and delegates the lookup.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Encapsulation:** Vault-specific logic (unlock dates, strategies) is hidden behind the domain layer.
 */
export default class GetVaultDetailsQueryResolver implements IQueryResolver {
  public readonly name: string = 'getVaultDetails'; // HOW: Matches 'schema.graphql'.
  public readonly useSchemas: Array<string> = []; // WHY: Direct read, no messaging needed.

  /**
   * resolve
   *
   * HOW IT WORKS:
   * 1. Extracts application context.
   * 2. Delegates to VaultImplementation.getVaultDetails().
   */
  public resolve(_parent: unknown, _args: unknown, contextValue: IResolverContext | undefined) {
    const context = contextValue!.context; // WHY: Access to loggers and DB via singleton.

    context.logger.debug('Fetching vault details...');

    // HOW: Domain injection via constructor.
    const vaultImplementation = new VaultImplementation(ImplementationMode.GraphQL, context);

    return vaultImplementation.getVaultDetails();
  }
}
