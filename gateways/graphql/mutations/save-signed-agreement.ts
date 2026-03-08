// Application imports
import { KYCImplementation, SaveSignedAgreementResponse } from '@domains/cashflows/kyc/implementations/kyc'; // KYC domain logic.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL mutation contracts and types.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * SaveSignedAgreementMutationResolver
 *
 * Records the user's acceptance of a legal agreement/ToS.
 *
 * HOW IT WORKS:
 * Instantiates 'KYCImplementation' and persists the agreement ID for the authenticated user.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Compliance:** Legal agreements are critical for regulatory compliance and must be recorded through the vetted KYC domain.
 */
export default class SaveSignedAgreementMutationResolver implements IMutationResolver {
  public readonly name = 'saveSignedAgreement'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: Direct DB write, no Kafka registration required.

  /**
   * resolve
   *
   * HOW IT WORKS:
   * 1. Logs the agreement ID for tracing.
   * 2. Delegates the persistence to the domain.
   */
  resolve: IResolverParams = (_parent, args, contextValue): Promise<SaveSignedAgreementResponse> => {
    // WHY: Provides an audit trail for legal compliance.
    contextValue?.context.logger.debug({ args }, 'saveSignedAgreement mutation executed');

    const kyc = new KYCImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return kyc.saveSignedAgreement(args);
  };
}
