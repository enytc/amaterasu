// Module imports
import { cleanEnv, str } from 'envalid'; // industry-standard utility for robust environment validation.

/**
 * IDiditConfiguration
 *
 * Defines the contract for external secrets required to interact with the Didit Identity API.
 *
 * WHY:
 * 1. **Integration Safety:** Ensures all required API keys and workflow identifiers are available before any request is made.
 * 2. **Type Safety:** Maps raw environment strings into a strictly typed interface for use in the provider logic.
 */
export interface IDiditConfiguration {
  url: string; // The base URL for the Didit Identity Service.
  apiKey: string; // Private API key for server-side authentication.
  workflowId: string; // Unique identifier for the specific KYC/Identity verification flow.
  webhookSecret: string; // Secret used to verify the authenticity of Didit's asynchronous event callbacks.
}

/**
 * cachedConfig
 * WHY: Simple singleton to avoid redundant environment parsing on every configuration read.
 */
let cachedConfig: IDiditConfiguration | null = null;

/**
 * getValidatedConfig
 *
 * Performs runtime validation of Didit-specific environment variables.
 *
 * HOW IT WORKS:
 * 1. Uses 'envalid' to ensure all required fields are present in 'process.env'.
 * 2. Caches the validated object to ensure future accesses are performant.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Reliability:** Prevents the application from attempting calls with missing credentials, which would fail cryptically.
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
 * diditConfig
 *
 * Publicly exported configuration object with lazy validation.
 *
 * HOW IT WORKS:
 * Utilizes JavaScript getters to defer 'process.env' validation until the first time an identity flow is triggered.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Efficiency:** Avoids unnecessary I/O and CPU work during start-up for services that do not use Didit.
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
