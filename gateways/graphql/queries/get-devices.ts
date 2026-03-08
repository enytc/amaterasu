// Application imports
import { DeviceImplementation, GetDevicesRequest } from '@domains/account/device/implementations/device'; // Domain logic for device management.
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql'; // GraphQL resolver contracts.
import { ImplementationMode } from '@framework/interfaces/implementation'; // Universal domain execution mode.

/**
 * GetDevicesQueryResolver
 *
 * Retrieves a list of devices associated with the authenticated user.
 *
 * HOW IT WORKS:
 * Passes the 'GetDevicesRequest' arguments directly to the 'DeviceImplementation' domain-side.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Separation of Concerns:** The API layer handles transport/parsing, while the domain layer handles authorization and DB lookups.
 */
export default class GetDevicesQueryResolver implements IQueryResolver {
  public readonly name = 'getDevices'; // HOW: Defined in 'schema.graphql'.
  public readonly useSchemas = []; // WHY: No cross-service messaging required.

  /**
   * resolve
   * WHY: Audits the request and executes the domain lookup.
   */
  resolve: IResolverParams = (_parent, args: GetDevicesRequest, contextValue, _info) => {
    contextValue?.context.logger.debug('get devices query executed');

    const device = new DeviceImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return device.getDevices(args);
  };
}
