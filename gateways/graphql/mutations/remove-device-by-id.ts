// Application imports
import { RemoveDeviceResponse, DeviceImplementation } from '@domains/account/device/implementations/device';
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class RemoveDeviceByIdMutationResolver implements IMutationResolver {
  public readonly name = 'removeDeviceById';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<RemoveDeviceResponse> => {
    contextValue?.context.logger.debug('remove device by id mutation executed');

    const device = new DeviceImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return device.removeDeviceById(args);
  };
}
