// Application imports
import { DeviceImplementation, RemoveDeviceResponse } from '@domains/account/device/implementations/device'; // Device domain logic.
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL mutation contracts.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Operational mode.

/**
 * RemoveDeviceByIdMutationResolver
 *
 * De-registers a specific device from the user's account (e.g., after loss or upgrade).
 *
 * HOW IT WORKS:
 * Instantiates 'DeviceImplementation' and triggers the removal logic for the specified ID.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Safety:** Device removal affects MFA and notification routing, requiring a validated domain transition.
 */
export default class RemoveDeviceByIdMutationResolver implements IMutationResolver {
  public readonly name = 'removeDeviceById'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: Direct DB removal in this sync flow.

  /**
   * resolve
   * WHY: Reduces the attack surface by allowing users to revoke access for unused devices.
   */
  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<RemoveDeviceResponse> => {
    contextValue?.context.logger.debug('remove device by id mutation executed');

    const device = new DeviceImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return device.removeDeviceById(args);
  };
}
