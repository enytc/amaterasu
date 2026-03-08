import { VaultImplementation } from '@domains/portfolio/vaults/implementations/vault'; // Domain logic for custodial vaults.
import { IMutationResolver, IResolverContext } from '@framework/interfaces/graphql'; // GraphQL resolver contracts and context.
import { ImplementationMode } from '@framework/interfaces/implementation'; // operational mode.
import { VaultStrategyType } from '@prisma/client'; // Common types for strategies.

/**
 * CreateVaultMutation
 *
 * Provisions a new custodial wallet and investment vault for the user.
 *
 * HOW IT WORKS:
 * Instantiates 'VaultImplementation' and delegates the complex wallet orchestration (KMS, TEE) to the domain layer.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Safety:** Vault creation is an idempotent financial operation that must be shielded from the API layer's transient state.
 */
export default class CreateVaultMutation implements IMutationResolver {
  public readonly name: string = 'createVault'; // HOW: Matches field in Mutation type.
  public readonly useSchemas: Array<string> = []; // WHY: direct DB persistence in this flow.

  /**
   * resolve
   *
   * HOW IT WORKS:
   * 1. Verifies that 'userId' exists in context (extra guard).
   * 2. Delegates to vaultImplementation.createVault().
   */
  public async resolve(_: unknown, args: { period: number; strategy: VaultStrategyType }, contextValue: IResolverContext | undefined) {
    const context = contextValue!.context; // WHY: Access to global DI system.
    const userId = context.currentUser?.id;

    // WHY: Although '@requiresAuth' is on the schema, we verify 'userId' here for absolute type safety.
    if (!userId) {
      return {
        success: false,
      };
    }

    const vaultImplementation = new VaultImplementation(ImplementationMode.GraphQL, context);

    // HOW: Merges metadata generation and DB persistence in a single unit of work.
    const vault = await vaultImplementation.createVault(userId, args.period, args.strategy);

    return {
      success: !!vault,
    };
  }
}
