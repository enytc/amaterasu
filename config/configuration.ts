// Module imports
import { cleanEnv, num, str } from 'envalid';

// Environment definitions
const env = cleanEnv(process.env, {
  // General
  NODE_ENV: str({ choices: ['development', 'test', 'production', 'staging'] }),
  LOG_LEVEL: str({
    choices: ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'],
  }),
  GLOBAL_TIMEOUT: num(),
  NAMESPACE: str(),
  // Dependencies
  SENTRY_DSN: str(),
  REDIS_URL: str(),
  DATABASE_URL: str(),
  KAFKA_URL: str(),
  KAFKA_SCHEMA_REGISTRY_URL: str(),
  I18N_DEFAULT_LOCALE: str(),
  // Gateways
  GATEWAY_NAME: str({
    default: 'webhooks',
  }),
  GATEWAY_HOST: str({
    default: '0.0.0.0',
  }),
  GATEWAY_PORT: num({
    default: 8881,
  }),
  GATEWAY_CORS_ORIGIN: str({
    default: '*',
  }),
  // Providers
  TWILIO_ACCOUNT_SID: str(),
  TWILIO_AUTH_TOKEN: str(),
  TWILIO_VERIFY_SID: str(),
  TWILIO_PHONE_NUMBER: str(),
  RESEND_FROM_EMAIL: str(),
  RESEND_API_KEY: str(),
  APNS_KEY_PATH: str(),
  APNS_KEY_ID: str(),
  APNS_TEAM_ID: str(),
  APNS_BUNDLE_ID: str(),
  APNS_ENVIRONMENT: str(),
  // Service
  SERVICE_TYPE: str({
    choices: ['graphql', 'rest', 'consumer', 'cronjob'],
  }),
  SERVICE_NAME: str(),
});

// Type definitions
interface TwilioConfig {
  accountSid: string;
  authToken: string;
  verifySid: string;
  phoneNumber: string;
}

interface ResendConfig {
  fromEmail: string;
  apiKey: string;
}

interface APNSConfig {
  keyPath: string;
  keyId: string;
  teamId: string;
  bundleId: string;
  environment: boolean;
}

interface ProvidersConfig {
  twilio: TwilioConfig;
  resend: ResendConfig;
  apns: APNSConfig;
}

interface EnvironmentConfig {
  name: string;
  timeout: number;
  isProd: boolean;
  isStag: boolean;
  isTest: boolean;
  isDev: boolean;
}

interface LoggerConfig {
  level: string;
}

interface SharedConfig {
  providers: ProvidersConfig;
}

interface ServiceConfig {
  type: string;
  name: string;
}

interface RedisConfig {
  webhooks: string;
  subscriptions: string;
  tokens: string;
  audit: string;
  cache: string;
}

interface CockroachdbConfig {
  url: string;
  logging: boolean;
  timeTravelQueries: boolean;
}

interface KafkaConfig {
  url: string;
  schemaRegistryUrl: string;
  requestTimeout: number;
  connectionTimeout: number;
  enforceRequestTimeout: boolean;
  deadLetterTopic: string;
  deadLetterSchemaName: string;
}

interface GatewayCorsConfig {
  origin: string;
}

interface GatewayConfig {
  name: string;
  host: string;
  port: number;
  cors: GatewayCorsConfig;
}

interface SentryConfig {
  dsn: string;
}

interface I18nConfig {
  defaultLocale: string;
}

interface FrameworkConfig {
  service: ServiceConfig;
  redis: RedisConfig;
  cockroachdb: CockroachdbConfig;
  kafka: KafkaConfig;
  gateway: GatewayConfig;
  sentry: SentryConfig;
  i18n: I18nConfig;
}

export interface IConfiguration {
  namespace: string;
  environment: EnvironmentConfig;
  logger: LoggerConfig;
  shared: SharedConfig;
  framework: FrameworkConfig;
}

// Structured Configs
const configurations: IConfiguration = {
  namespace: env.NAMESPACE,
  environment: {
    name: env.NODE_ENV,
    timeout: env.GLOBAL_TIMEOUT,
    isProd: env.isProduction,
    isStag: env.NODE_ENV === 'staging',
    isTest: env.isTest,
    isDev: env.isDevelopment,
  },
  logger: {
    level: env.LOG_LEVEL,
  },
  shared: {
    providers: {
      twilio: {
        accountSid: env.TWILIO_ACCOUNT_SID,
        authToken: env.TWILIO_AUTH_TOKEN,
        verifySid: env.TWILIO_VERIFY_SID,
        phoneNumber: env.TWILIO_PHONE_NUMBER,
      },
      resend: {
        fromEmail: env.RESEND_FROM_EMAIL,
        apiKey: env.RESEND_API_KEY,
      },
      apns: {
        keyPath: env.APNS_KEY_PATH,
        keyId: env.APNS_KEY_ID,
        teamId: env.APNS_TEAM_ID,
        bundleId: env.APNS_BUNDLE_ID,
        environment: env.APNS_ENVIRONMENT === 'production',
      },
    },
  },
  framework: {
    service: {
      type: env.SERVICE_TYPE,
      name: env.SERVICE_NAME,
    },
    redis: {
      webhooks: `${env.REDIS_URL}/0`,
      subscriptions: `${env.REDIS_URL}/1`,
      tokens: `${env.REDIS_URL}/2`,
      audit: `${env.REDIS_URL}/3`,
      cache: `${env.REDIS_URL}/4`,
    },
    cockroachdb: {
      url: env.DATABASE_URL,
      logging: false,
      timeTravelQueries: false,
    },
    kafka: {
      url: env.KAFKA_URL,
      schemaRegistryUrl: env.KAFKA_SCHEMA_REGISTRY_URL,
      requestTimeout: 30000,
      connectionTimeout: 30000,
      enforceRequestTimeout: true,
      deadLetterTopic: `${env.NAMESPACE}-dead-letter`,
      deadLetterSchemaName: 'domains.system.schemas.dead-letter',
    },
    gateway: {
      name: env.GATEWAY_NAME,
      host: env.GATEWAY_HOST,
      port: env.GATEWAY_PORT,
      cors: { origin: env.GATEWAY_CORS_ORIGIN },
    },
    sentry: {
      dsn: env.SENTRY_DSN,
    },
    i18n: {
      defaultLocale: env.I18N_DEFAULT_LOCALE,
    },
  },
};

// Export configurations
export default configurations;
