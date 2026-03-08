// Application imports
import { CreateKYCSessionResponse, KYCImplementation } from '@domains/cashflows/kyc/implementations/kyc'; // KYC domain logic.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL mutation contracts and types.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * CreateKYCSessionMutationResolver
 *
 * Initiates an identity verification workflow with the external KYC provider (Didit/Bridge).
 *
 * HOW IT WORKS:
 * Instantiates the 'KYCImplementation' and requests a new session based on the provided URI.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Centralization:** KYC workflows involve external API calls and webhook registrations, which are best handled in the domain layer.
 */
export default class CreateKYCSessionMutationResolver implements IMutationResolver {
  public readonly name = 'createKYCSession'; // HOW: Matches schema field.
  public readonly useSchemas = []; // WHY: Synchronous session generation.

  /**
   * resolve
   *
   * HOW IT WORKS:
   * 1. Logs 'idempotencyKey' for tracing.
   * 2. Delegates session creation to the domain.
   */
  resolve: IResolverParams = (_parent, args, contextValue): Promise<CreateKYCSessionResponse> => {
    // WHY: Idempotency keys are crucial for preventing duplicate sessions during network retries.
    contextValue?.context.logger.debug({ args }, 'createKYCSession mutation executed');

    const kyc = new KYCImplementation(ImplementationMode.GraphQL, contextValue?.context);

    // HOW: Passes the 'args' (redirectUri, idempotencyKey) directly to the implementation.
    return kyc.createKYCSession(args);
  };
}
