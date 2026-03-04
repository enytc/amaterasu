// Application imports
import { RegisterDeviceResponse, DeviceImplementation } from '@domains/account/device/implementations/device';
import { IMutationResolver, IResolverParams } from '@framework/interfaces/graphql';
import { ImplementationMode } from '@framework/interfaces/implementation';

export default class RegisterDeviceMutationResolver implements IMutationResolver {
  public readonly name = 'registerDevice';
  public readonly useSchemas = [];

  resolve: IResolverParams = (_parent, args, contextValue, _info): Promise<RegisterDeviceResponse> => {
    contextValue?.context.logger.debug('register device mutation executed');

    const device = new DeviceImplementation(ImplementationMode.GraphQL, contextValue?.context);

    return device.registerDevice(args);
  };
}
