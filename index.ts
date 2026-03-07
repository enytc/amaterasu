// Error Reporting
import { captureException } from '@framework/dependencies/error-reporter';

// Application imports
import config from '@config/configuration';
import { createCronJobRunner } from '@framework/cronjob/runner';
import { createGraphQLServer } from '@framework/graphql/server';
import { createGrpcServer } from '@framework/grpc/server';
import { Context } from '@framework/interfaces/context';
import { createConsumer } from '@framework/kafka/consumer';
import { createRestServer } from '@framework/rest/server';
import { createTaskRunner } from '@framework/task/runner';

// Module imports
import * as pino from 'pino';

const logger = pino.default({ name: config.core.namespace, level: config.observability.logger.level });

const taskInitializer = async (context: Context) => {
  await createTaskRunner(context);
};

const cronjobInitializer = async (context: Context) => {
  const runner = await createCronJobRunner(context);

  runner.startAll();
};

const consumerInitializer = async (context: Context) => {
  const consumer = await createConsumer(context);

  await consumer.connectConsumer();

  await consumer.run();
};

const restGatewayInitializer = async (context: Context) => {
  const server = await createRestServer(context);

  await server.start();
};

const graphqlGatewayInitializer = async (context: Context) => {
  const server = await createGraphQLServer(context);

  await server.start();
};

const grpcServiceInitializer = async (context: Context) => {
  const server = await createGrpcServer(context);

  await server.start();
};

const serviceType = config.core.service.type;
const serviceName = config.core.service.name;

const applicationLogger = logger.child({
  service_type: serviceType,
  service_name: serviceName,
});

const main = async () => {
  const context = {
    config: config,
    logger: applicationLogger,
  };

  switch (serviceType) {
    case 'task':
      await taskInitializer(context);
      break;

    case 'cronjob':
      await cronjobInitializer(context);
      break;

    case 'consumer':
      await consumerInitializer(context);
      break;

    case 'rest':
      await restGatewayInitializer(context);
      break;

    case 'graphql':
      await graphqlGatewayInitializer(context);
      break;

    case 'grpc':
      await grpcServiceInitializer(context);
      break;

    default:
      throw new Error(`Invalid service type: ${serviceType}`);
  }
};

const globalErrorHandler = (error: Error) => {
  logger.error(error, 'An error occured in the main entrypoint');

  captureException(error);

  process.exit(1);
};

main().catch(globalErrorHandler);
