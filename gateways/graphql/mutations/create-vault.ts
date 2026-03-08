import { VaultImplementation } from '@domains/portfolio/vaults/implementations/vault'; // Business logic implementation.
import { IMutationResolver, IResolverContext } from '@framework/interfaces/graphql'; // Interface for GraphQL context wrapper.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode for domain logic.
import { VaultStrategyType } from '@prisma/client'; // Strategy profile types.

/**
 * CreateVaultMutation Class
 *
 * Exposes the custodial wallet and vault creation functionality to the GraphQL API.
 * This resolver acts as a thin wrapper around the domain implementation.
 */
export default class CreateVaultMutation implements IMutationResolver {
  /**
   * The field name in the Mutation type.
   */
  public readonly name: string = 'createVault';

  /**
   * Schemas used by this mutation (none required for direct persistence).
   */
  public readonly useSchemas: Array<string> = [];

  /**
   * Resolver execution logic.
   *
   * @param _ Unused parent object.
   * @param args Mutation arguments (period and strategy).
   * @param contextValue GraphQL execution context.
   * @returns A promise resolving to the creation status.
   */
  public async resolve(_: unknown, args: { period: number; strategy: VaultStrategyType }, contextValue: IResolverContext | undefined) {
    // Extract the application context and current user from the GraphQL wrapper.
    const context = contextValue!.context;
    const userId = context.currentUser?.id;

    // 1. Ensure the user is authenticated.
    if (!userId) {
      return {
        success: false,
      };
    }

    // 2. Instantiate the Vault domain implementation.
    const vaultImplementation = new VaultImplementation(ImplementationMode.GraphQL, context);

    // 3. Delegate the operation to the domain implementation for direct persistence.
    // This merges timestamp calculation and database creation in a single transaction.
    const vault = await vaultImplementation.createVault(userId, args.period, args.strategy);

    // 4. Return the creation status.
    return {
      success: !!vault,
    };
  }
}
