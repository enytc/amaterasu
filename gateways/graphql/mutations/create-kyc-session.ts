// Application imports
import { KYCImplementation, CreateKYCSessionResponse } from '@domains/cashflows/kyc/implementations/kyc'; // KYC implementation and response type.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver interface and types.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Implementation mode enum.

/**
 * CreateKYCSessionMutationResolver Class
 *
 * HOW IT WORKS:
 * This resolver acts as the entry point for the 'createKYCSession' GraphQL mutation.
 * It instantiates the KYCImplementation and delegates the logic to generate a KYC session.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Thin Resolver Pattern:** Keeps the resolver focused only on the GraphQL layer,
 *    delegating business logic to the domain implementation.
 * 2. **Authentication:** Relies on the @requiresAuth directive defined in the schema for access control.
 */
export default class CreateKYCSessionMutationResolver implements IMutationResolver {
  /**
   * The name of the mutation as defined in the GraphQL schema.
   */
  public readonly name = 'createKYCSession';

  /**
   * Schemas to be used for additional validation (if any).
   */
  public readonly useSchemas = [];

  /**
   * Resolves the createKYCSession mutation.
   *
   * @param _parent The parent object (unused).
   * @param args The mutation arguments (redirectUri).
   * @param contextValue The GraphQL context containing the Amaterasu context.
   * @returns A promise resolving to the CreateKYCSessionResponse.
   */
  resolve: IResolverParams = (_parent, args, contextValue): Promise<CreateKYCSessionResponse> => {
    // 1. Log the execution of the mutation for debugging purposes.
    contextValue?.context.logger.debug({ args }, 'createKYCSession mutation executed');

    // 2. Instantiate the KYCImplementation with the current context.
    const kyc = new KYCImplementation(ImplementationMode.GraphQL, contextValue?.context);

    // 3. Delegate the logic to the implementation method.
    return kyc.createKYCSession(args);
  };
}
