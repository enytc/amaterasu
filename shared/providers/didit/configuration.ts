// Module imports
import { cleanEnv, str } from 'envalid';

/**
 * IDiditConfiguration Interface
 *
 * Defines the structure of the Didit-specific configuration.
 */
export interface IDiditConfiguration {
  url: string;
  apiKey: string;
  workflowId: string;
  webhookSecret: string;
}

/**
 * Internal cache for the validated configuration.
 */
let cachedConfig: IDiditConfiguration | null = null;

/**
 * Validates environment variables and returns the configuration object.
 */
const getValidatedConfig = (): IDiditConfiguration => {
  if (!cachedConfig) {
    const env = cleanEnv(process.env, {
      DIDIT_URL: str(),
      DIDIT_API_KEY: str(),
      DIDIT_WORKFLOW_ID: str(),
      DIDIT_WEBHOOK_SECRET: str(),
    });

    cachedConfig = {
      url: env.DIDIT_URL,
      apiKey: env.DIDIT_API_KEY,
      workflowId: env.DIDIT_WORKFLOW_ID,
      webhookSecret: env.DIDIT_WEBHOOK_SECRET,
    };
  }

  return cachedConfig;
};

/**
 * Didit Provider Configuration
 *
 * HOW IT WORKS:
 * Uses JavaScript getters to trigger validation ONLY when a property is accessed.
 */
export const diditConfig: IDiditConfiguration = {
  get url() {
    return getValidatedConfig().url;
  },
  get apiKey() {
    return getValidatedConfig().apiKey;
  },
  get workflowId() {
    return getValidatedConfig().workflowId;
  },
  get webhookSecret() {
    return getValidatedConfig().webhookSecret;
  },
};
