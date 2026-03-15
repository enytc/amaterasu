// Module imports
import { cleanEnv, num, str } from 'envalid';

/**
 * ============================================================================
 * AMATERASU GLOBAL CONFIGURATION
 * ============================================================================
 * The single source of truth for all global, non-domain-specific environment variables.
 *
 * HOW IT WORKS:
 * 1. Uses 'envalid' to strictly validate and cast process.env variables at startup.
 * 2. Organizes raw variables into a deeply nested, strongly typed configuration tree.
 * 3. Provides a helper 'unescape' to handle complex multi-line strings (e.g., PEM certificates) passed via Docker.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Reliability:** Validating configs on boot prevents "runtime surprises" caused by missing env vars deep in the business logic.
 * **Maintainability:** Strongly typed interfaces ensure that developers get IDE autocompletion and type-safety across the entire codebase.
 * ============================================================================
 */
const unescape = (val: string): string =>
  val
    .replace(/^"|"$/g, '') // WHY: Strips surrounding quotes added by some CI/CD or Docker environments.
    .replace(/\\n/g, '\n'); // WHY: Restores newlines for PEM certificates that were escaped as literals in env files.

const env = cleanEnv(process.env, {
  // --------------------------------------------------------------------------
  // Core: Environment & Identity
  // --------------------------------------------------------------------------
  // The execution environment
  NODE_ENV: str({ choices: ['development', 'test', 'staging', 'production'] }),
  // The Kubernetes namespace (e.g., amaterasu, staging)
  NAMESPACE: str(),
  // The execution mode of the current process
  SERVICE_TYPE: str({
    choices: ['graphql', 'rest', 'grpc', 'consumer', 'cronjob', 'task'],
  }),
  // The dot-notation name of the service (e.g., domains.portfolio.wallets.services.wallet)
  SERVICE_NAME: str(),
  // Global timeout for long-running operations in ms
  GLOBAL_TIMEOUT: num(),

  // --------------------------------------------------------------------------
  // Core: Networking
  // --------------------------------------------------------------------------
  // Unified networking config used by all active servers (GraphQL, REST, gRPC)
  // The interface IP to bind to
  HOST: str({ default: '0.0.0.0' }),
  // The primary port the service listens on
  PORT: num(),

  // Specific to the Edge API Gateways (REST/GraphQL)
  // Identifier for the specific API Gateway running
  GATEWAY_NAME: str({
    choices: ['graphql', 'webhooks', 'unknown'],
    default: 'unknown', // Providing default for non-gateway contexts
  }),
  // CORS allowed origins
  GATEWAY_CORS_ORIGIN: str({
    default: '*',
  }),

  // --------------------------------------------------------------------------
  // Observability & Telemetry
  // --------------------------------------------------------------------------
  LOG_LEVEL: str({
    choices: ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'],
    default: 'info',
  }),
  // Sentry endpoint for error reporting
  SENTRY_DSN: str(),

  // --------------------------------------------------------------------------
  // Data Infrastructure & Streaming
  // --------------------------------------------------------------------------
  // CockroachDB/PostgreSQL connection string
  DATABASE_URL: str(),
  DATABASE_CA_CERT: str({ default: '' }),
  DATABASE_CONNECTION_LIMIT: num({ default: 20 }),
  // Base Redis/Dragonfly connection string
  REDIS_URL: str(),
  // Kafka broker endpoints (comma separated)
  KAFKA_URL: str(),
  KAFKA_CA_CERT: str({ default: '' }),
  KAFKA_ACCESS_CERT: str({ default: '' }),
  KAFKA_ACCESS_KEY: str({ default: '' }),
  // Confluent Schema Registry endpoint
  KAFKA_SCHEMA_REGISTRY_URL: str(),

  // --------------------------------------------------------------------------
  // External Provider Interfaces (Adapters)
  // --------------------------------------------------------------------------
  WALLET_PROVIDER: str({
    choices: ['wallet-mock', 'magic'],
    default: 'wallet-mock',
  }),
  FIAT_RAILS_PROVIDER: str({
    choices: ['bridge'],
    default: 'bridge',
  }),
  IDENTITY_PROVIDER: str({
    choices: ['didit'],
    default: 'didit',
  }),
  KMS_PROVIDER: str({
    choices: ['infisical', 'kms-mock'],
    default: 'kms-mock',
  }),

  // --------------------------------------------------------------------------
  // External Provider Secrets & Configs
  // --------------------------------------------------------------------------
  RESEND_FROM_EMAIL: str(),
  RESEND_API_KEY: str(),
  APP_STORE_TEAM_ID: str(),
  APP_STORE_BUNDLE_ID: str(),
  APP_STORE_ENVIRONMENT: str(),
  EXPO_ACCESS_TOKEN: str(),

  // --------------------------------------------------------------------------
  // Bridge Fiat Rails Configs
  // --------------------------------------------------------------------------
  BRIDGE_URL: str(),
  BRIDGE_ENDORSEMENTS: str(),
  BRIDGE_WEBHOOK_PUBLIC_KEY: str(),

  // --------------------------------------------------------------------------
  // Business Logic Defaults
  // --------------------------------------------------------------------------
  I18N_DEFAULT_LOCALE: str({ default: 'pt' }),
  VAULT_MIN_PERIOD: num({ default: 5 }),
  VAULT_MAX_PERIOD: num({ default: 10 }),
  MAINNET_CHAIN_ID: num({
    default: 1,
  }),
  TESTNET_CHAIN_ID: num({
    default: 11155111, // Sepolia
  }),
});

/**
 * ============================================================================
 * INTERFACES
 * ============================================================================
 * Strongly typed definitions for the structured configuration object below.
 */

interface CoreConfig {
  namespace: string;
  environment: {
    name: string;
    timeout: number;
    isProd: boolean;
    isStag: boolean;
    isTest: boolean;
    isDev: boolean;
  };
  service: {
    type: string;
    name: string;
  };
  network: {
    host: string;
    port: number;
  };
}

interface ObservabilityConfig {
  logger: { level: string };
  sentry: { dsn: string };
}

interface DataConfig {
  database: { url: string; caCert?: string; connectionLimit?: number };
  redis: {
    webhooks: string;
    subscriptions: string;
    tokens: string;
    audit: string;
    cache: string;
    rateLimit: string;
    cronjobs: string;
  };
  kafka: {
    url: string;
    caCert?: string;
    accessCert?: string;
    accessKey?: string;
    schemaRegistryUrl: string;
    requestTimeout: number;
    connectionTimeout: number;
    enforceRequestTimeout: boolean;
    deadLetterTopic: string;
    deadLetterSchemaName: string;
  };
}

interface ExternalProvidersConfig {
  adapters: {
    wallet: string;
    kms: string;
    fiatRails: string;
    identity: string;
  };
  bridge: {
    url: string;
    endorsements: string[];
    webhookPublicKey: string;
  };
  resend: { fromEmail: string; apiKey: string };
  appStore: { teamId: string; bundleId: string; environment: boolean };
  expo: { accessToken: string };
}

interface GatewayConfig {
  name: string;
  cors: { origin: string };
}

interface BusinessConfig {
  i18n: { defaultLocale: string };
  vault: { min: number; max: number };
  strategy: {
    stability: { btc: number; eth: number; usdc: number; [key: string]: number };
    wealth: { btc: number; eth: number; usdc: number; [key: string]: number };
  };
  ethereum: { mainnetChainId: number; testnetChainId: number };
}

export interface IConfiguration {
  core: CoreConfig;
  observability: ObservabilityConfig;
  data: DataConfig;
  providers: ExternalProvidersConfig;
  gateway: GatewayConfig;
  business: BusinessConfig;
}

/**
 * ============================================================================
 * EXPORTED CONFIGURATION TREE
 * ============================================================================
 * The centralized, strictly-typed configuration object injected into the
 * application Context.
 *
 * WHY: This object is the system's "wiring diagram". By grouping related settings
 * (e.g., observability, data, providers), we create a clean API for implementation logic.
 */
const configurations: IConfiguration = {
  core: {
    namespace: env.NAMESPACE,
    environment: {
      name: env.NODE_ENV,
      timeout: env.GLOBAL_TIMEOUT,
      isProd: env.isProduction,
      isStag: env.NODE_ENV === 'staging',
      isTest: env.isTest,
      isDev: env.isDevelopment,
    },
    service: {
      type: env.SERVICE_TYPE,
      name: env.SERVICE_NAME,
    },
    network: {
      host: env.HOST,
      port: env.PORT,
    },
  },
  observability: {
    logger: {
      level: env.LOG_LEVEL,
    },
    sentry: {
      dsn: env.SENTRY_DSN,
    },
  },
  data: {
    database: {
      url: env.DATABASE_URL,
      caCert: unescape(env.DATABASE_CA_CERT),
      connectionLimit: env.DATABASE_CONNECTION_LIMIT,
    },
    redis: {
      // Redis databases are logically isolated by numeric index
      webhooks: `${env.REDIS_URL}/1`,
      subscriptions: `${env.REDIS_URL}/2`,
      tokens: `${env.REDIS_URL}/3`,
      audit: `${env.REDIS_URL}/4`,
      cache: `${env.REDIS_URL}/5`,
      rateLimit: `${env.REDIS_URL}/6`,
      cronjobs: `${env.REDIS_URL}/7`,
    },
    kafka: {
      url: env.KAFKA_URL,
      caCert: unescape(env.KAFKA_CA_CERT),
      accessCert: unescape(env.KAFKA_ACCESS_CERT),
      accessKey: unescape(env.KAFKA_ACCESS_KEY),
      schemaRegistryUrl: env.KAFKA_SCHEMA_REGISTRY_URL,
      requestTimeout: 30000,
      connectionTimeout: 30000,
      enforceRequestTimeout: true,
      deadLetterTopic: 'dead-letter',
      deadLetterSchemaName: 'framework.system.schemas.dead-letter',
    },
  },
  providers: {
    adapters: {
      wallet: env.WALLET_PROVIDER,
      kms: env.KMS_PROVIDER,
      fiatRails: env.FIAT_RAILS_PROVIDER,
      identity: env.IDENTITY_PROVIDER,
    },
    bridge: {
      url: env.BRIDGE_URL,
      endorsements: env.BRIDGE_ENDORSEMENTS.split(','), // HOW: Splits CSV from ENV into a usable array.
      webhookPublicKey: unescape(env.BRIDGE_WEBHOOK_PUBLIC_KEY),
    },
    resend: {
      fromEmail: env.RESEND_FROM_EMAIL,
      apiKey: env.RESEND_API_KEY,
    },
    appStore: {
      teamId: env.APP_STORE_TEAM_ID,
      bundleId: env.APP_STORE_BUNDLE_ID,
      environment: env.APP_STORE_ENVIRONMENT === 'production',
    },
    expo: {
      accessToken: env.EXPO_ACCESS_TOKEN,
    },
  },
  gateway: {
    name: env.GATEWAY_NAME,
    cors: { origin: env.GATEWAY_CORS_ORIGIN },
  },
  business: {
    i18n: {
      defaultLocale: env.I18N_DEFAULT_LOCALE,
    },
    vault: {
      min: env.VAULT_MIN_PERIOD,
      max: env.VAULT_MAX_PERIOD,
    },
    strategy: {
      stability: { btc: 20, eth: 20, usdc: 60 },
      wealth: { btc: 60, eth: 30, usdc: 10 },
    },
    ethereum: {
      mainnetChainId: env.MAINNET_CHAIN_ID,
      testnetChainId: env.TESTNET_CHAIN_ID,
    },
  },
};

export default configurations;
