// Error Reporting
import { captureException } from '@framework/dependencies/error-reporter'; // WHY: Global hook for capturing uncaught exceptions in Sentry/Logger.

// Application imports
import config from '@config/configuration'; // WHY: Centralized configuration schema.
import { createCronJobRunner } from '@framework/cronjob/runner'; // WHY: Module for handling scheduled background tasks.
import { createGraphQLServer } from '@framework/graphql/server'; // WHY: GQL API layer gateway.
import { createGrpcServer } from '@framework/grpc/server'; // WHY: High-performance internal service gateway.
import { Context } from '@framework/interfaces/context'; // WHY: Global dependency container for DI.
import { createConsumer } from '@framework/kafka/consumer'; // WHY: Event-driven business logic gateway.
import { createRestServer } from '@framework/rest/server'; // WHY: Standard REST/Webhook gateway.
import { createTaskRunner } from '@framework/task/runner'; // WHY: One-off worker execution engine.

// Module imports
import * as pino from 'pino'; // WHY: Production-grade structured logger.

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

/**
 * main
 *
 * The bootstrapper of the Amaterasu ecosystem.
 *
 * HOW IT WORKS:
 * 1. Resolves the 'SERVICE_TYPE' from the centralized configuration.
 * 2. Initializes a shared 'Context' containing the logger and config.
 * 3. Switches between different execution engines (REST, GQL, Kafka, etc.).
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Poly-Service Architecture:** Allows the same docker image to serve multiple roles (Gateway/Worker/Task) by simply changing environment variables.
 * **Unified Context:** Ensures all services share the same logging and configuration patterns, simplifying observability.
 */
const main = async () => {
  const context = {
    config: config,
    logger: applicationLogger,
  };

  switch (serviceType) {
    case 'task':
      await taskInitializer(context); // HOW: Executes ephemeral business tasks (e.g., migrations).
      break;

    case 'cronjob':
      await cronjobInitializer(context); // HOW: Handles recurring background jobs.
      break;

    case 'consumer':
      await consumerInitializer(context); // HOW: Subscribes to Kafka topics for async processing.
      break;

    case 'rest':
      await restGatewayInitializer(context); // HOW: Serves HTTP/JSON requests.
      break;

    case 'graphql':
      await graphqlGatewayInitializer(context); // HOW: Serves complex data queries.
      break;

    case 'grpc':
      await grpcServiceInitializer(context); // HOW: Serves internal service-to-service calls.
      break;

    default:
      throw new Error(`Invalid service type: ${serviceType}`);
  }
};

/**
 * globalErrorHandler
 * HOW: Captures unhandled promise rejections and exits the process to trigger a Kubernetes restart.
 */
const globalErrorHandler = (error: Error) => {
  logger.error(error, 'An error occured in the main entrypoint');

  captureException(error);

  process.exit(1);
};

main().catch(globalErrorHandler);
