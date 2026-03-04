// Application imports
import { walletEntrypointSchema } from '@domains/portfolio/wallets/schemas'; // Avro schema for wallet operations.
import { VaultImplementation } from '@domains/portfolio/vaults/implementations/vault'; // Business logic implementation.
import { IResolverContext } from '@framework/interfaces/graphql'; // Interface for GraphQL context wrapper.
import { IMutationResolver } from '@framework/interfaces/graphql'; // Interface for GraphQL mutation resolvers.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Execution mode for domain logic.
import { StrategyType } from '@prisma/client'; // Strategy profile types.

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
   * Schemas used by this mutation for Kafka operations.
   */
  public readonly useSchemas: Array<string> = [walletEntrypointSchema];

  /**
   * Resolver execution logic.
   *
   * @param _ Unused parent object.
   * @param args Mutation arguments (period and strategy).
   * @param contextValue GraphQL execution context.
   * @returns A promise resolving to the creation status.
   */
  public async resolve(_: unknown, args: { period: number; strategy: StrategyType }, contextValue: IResolverContext | undefined) {
    // Extract the application context from the GraphQL wrapper.
    const context = contextValue!.context;

    // 1. Instantiate the Vault domain implementation.
    // We pass the GraphQL mode and the current context for dependency injection.
    const vaultImplementation = new VaultImplementation(ImplementationMode.GraphQL, context);

    // 2. Delegate the operation to the domain implementation.
    // The implementation handles auth checks, parameter validation, and event publication.
    const response = await vaultImplementation.createVault({
      period: args.period,
      strategy: args.strategy,
      idempotencyKey: contextValue?.idempotencyKey,
    });

    // 3. Return the generic response.
    // If the implementation returned null (unauthenticated), we ensure a negative response
    // if the framework hasn't already thrown an error.
    return {
      success: response?.success || false,
    };
  }
}
