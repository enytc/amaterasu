// TypeORM
import 'reflect-metadata';

// Error Reporting
import { captureException, initializeErrorReporter } from '@framework/dependencies/error-reporter';

initializeErrorReporter();

// Application imports
import config from '@config/configuration';
import { createCronJobRunner } from '@framework/cronjob/runner';
import { createGraphQLServer } from '@framework/graphql/server';
import { Context } from '@framework/interfaces/context';
import { createConsumer } from '@framework/kafka/consumer';
import { createRestServer } from '@framework/rest/server';

// Module imports
import * as pino from 'pino';

const logger = pino.default({ name: 'amaterasu', level: config.logger.level });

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

const serviceType = config.framework.service.type;
const serviceName = config.framework.service.name;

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

    default:
      throw new Error(`Invalid service type: ${serviceType}`);
  }
};

const globalErrorHandler = (error: Error) => {
  captureException(error);

  logger.error(error, 'An error occured in the main entrypoint');
};

main().catch(globalErrorHandler);
