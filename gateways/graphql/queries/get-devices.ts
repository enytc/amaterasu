// Application imports
import { DeviceImplementation, GetDevicesRequest } from '@domains/account/device/implementations/device';
import { IQueryResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class GetDevicesQueryResolver implements IQueryResolver {
  public readonly name = 'getDevices';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, args: GetDevicesRequest, contextValue, _info) => {
    contextValue?.context.logger.debug('get devices query executed');

    const device = new DeviceImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return device.getDevices(args);
  };
}
