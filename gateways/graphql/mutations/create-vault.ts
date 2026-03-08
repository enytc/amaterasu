// Application imports
import { CreateVaultRequest, VaultCreationResponse, VaultImplementation } from '@domains/portfolio/vaults/implementations/vault'; // Domain logic for custodial vaults.
import { walletEntrypointSchema } from '@domains/portfolio/wallets/schemas';
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver contracts and context.
import { ImplementationMode } from '@framework/interfaces/implementation'; // operational mode.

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
  public readonly useSchemas: Array<string> = [walletEntrypointSchema]; // WHY: direct DB persistence in this flow.

  /**
   * resolve
   *
   * HOW IT WORKS:
   * 1. Instantiates 'VaultImplementation' in GraphQL mode.
   * 2. Delegates the entire orchestration to the domain layer.
   */
  public resolve: IResolverParams = (_parent, args: CreateVaultRequest, contextValue): Promise<VaultCreationResponse> => {
    const context = contextValue!.context; // WHY: Access to global DI system.

    const vaultImplementation = new VaultImplementation(ImplementationMode.GraphQL, context);

    // HOW: Standardizes the flow by delegating logic and security context resolution to the domain.
    return vaultImplementation.createVault({
      period: args.period,
      strategy: args.strategy,
      idempotencyKey: contextValue?.idempotencyKey,
    });
  };
}
