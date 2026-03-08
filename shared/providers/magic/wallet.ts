// Application imports
import { maskData } from '@framework/helpers/mask-data'; // Utility to sanitize sensitive PII from logs.
import { Context } from '@framework/interfaces/context'; // Universal execution context.
import { CreatedWallet, CreatedWalletGroup, CreateWalletOptions, IWalletProvider } from '@shared/adapters/wallet/interface'; // Abstract wallet contract and DTOs.
import { magicConfig } from '@shared/providers/magic/configuration'; // Local Magic environment settings.

/**
 * --- createWalletGroup Types ---
 */

/**
 * MagicRawWalletGroupResponse
 * WHY: Internal interface to map the raw HTTP response from Magic Labs during group creation.
 */
interface MagicRawWalletGroupResponse {
  data: {
    uuid: string;
    time_created: number;
    time_updated: number;
    metadata: {
      resource_id: string;
    };
  };
}

/**
 * MagicRawWalletGroupsListResponse
 * WHY: Maps the paginated list response from Magic's wallet group management API.
 */
interface MagicRawWalletGroupsListResponse {
  data: Array<{
    uuid: string;
    time_created: number;
    time_updated: number;
    metadata: {
      resource_id: string;
    };
  }>;
}

/**
 * --- createWallet Types ---
 */

/**
 * MagicRawWalletResponse
 * WHY: Maps the raw payload for individual custodial wallets from Magic's TEE environment.
 */
interface MagicRawWalletResponse {
  data: {
    uuid: string;
    time_created: number;
    time_updated: number | null;
    network: string;
    wallet_group_id: string;
    metadata: {
      resource_id: string;
    };
    key_type: string;
    public_address: string;
    recovery_key: string;
    access_key: string;
  };
}

/**
 * MagicProvider
 *
 * Concrete implementation of 'IWalletProvider' interfacing with Magic Labs' WaaS (Wallet-as-a-Service).
 *
 * HOW IT WORKS:
 * Leverages Magic's Trusted Execution Environment (TEE) to provision and manage hierarchical wallets.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Security:** Magic's TEE ensures that private keys are never exposed even to our backend.
 * 2. **Scalability:** Offloads complex key management and recovery logic to a specialized provider.
 */
export class MagicProvider implements IWalletProvider {
  private readonly context: Context; // Ref to global context for tracing and logging.

  /**
   * constructor
   * WHY: Injects context to enable structured logging of wallet life-cycle events.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * createWalletGroup
   *
   * Provisions a new logical container for a collection of wallets in Magic's system.
   *
   * HOW IT WORKS:
   * Issues a POST request to '/wallet_group' with a customer-defined 'resource_id'.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Organization:** Wallet groups allow us to group wallets.
   */
  public async createWalletGroup(resourceId: string): Promise<CreatedWalletGroup> {
    const config = magicConfig; // WHY: Lazily validates credentials before use.

    this.context.logger.debug({ resourceId }, 'Creating Magic Wallet Group');

    const response = await fetch(`${config.url}/wallet_group`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-magic-secret-key': config.secretKey, // WHY: Authenticates the request with Magic's management API.
      },
      body: JSON.stringify({
        metadata: {
          resource_id: resourceId,
        },
      }),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));

      // WHY: Standardizing error logs for faster incident response.
      this.context.logger.debug({ error: errorBody }, 'Magic Wallet Group creation raw error body');
      this.context.logger.error({ status: response.status, resourceId }, 'Magic Wallet Group creation failed');

      throw new Error(`Magic API error ${response.status}`);
    }

    const result = (await response.json()) as MagicRawWalletGroupResponse;
    const { data } = result;

    return {
      id: data.uuid,
      metadata: {
        resourceId: data.metadata.resource_id,
      },
    };
  }

  /**
   * createWallet
   *
   * Generates a new custodial wallet (typically ECDSA) within a specific Wallet Group.
   *
   * HOW IT WORKS:
   * 1. Issues a POST to '/wallet' with an optional 'encryption_context' for extra security.
   * 2. Maps the Magic-specific JSON response into our standardized 'CreatedWallet' interface.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Security:** We use 'maskData' on options to ensure that the 'encryptionContext' is never logged in plaintext.
   */
  public async createWallet(options: CreateWalletOptions): Promise<CreatedWallet> {
    const config = magicConfig;
    const network = 'mainnet'; // HOW: We default to mainnet for all custodial wallet provisioning.

    this.context.logger.debug({ options: maskData(options), network }, 'Creating Magic Wallet');

    const response = await fetch(`${config.url}/wallet`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-magic-secret-key': config.secretKey,
      },
      body: JSON.stringify({
        encryption_context: options.encryptionContext, // HOW: TEE-level encryption guard.
        network,
        wallet_group_id: options.walletGroupId,
        metadata: {
          resource_id: options.resourceId,
        },
      }),
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));

      // WHY: Detailed technical logging for developers, clean error message for consumers.
      this.context.logger.debug({ error: errorBody, options: maskData(options) }, 'Magic Wallet creation raw error details');
      this.context.logger.error({ status: response.status, resourceId: options.resourceId }, 'Magic Wallet creation failed');

      throw new Error(`Magic API error ${response.status}`);
    }

    const result = (await response.json()) as MagicRawWalletResponse;
    const { data } = result;

    return {
      id: data.uuid,
      publicAddress: data.public_address,
      network: data.network,
      walletGroupId: data.wallet_group_id,
      accessKey: data.access_key,
      recoveryKey: data.recovery_key,
      metadata: {
        resourceId: data.metadata.resource_id,
      },
    };
  }

  /**
   * getWalletGroupId
   *
   * Lookups the unique UUID of a Wallet Group by its user-defined 'resourceId'.
   *
   * HOW IT WORKS:
   * 1. Fetches all wallet groups from the '/wallet_groups' endpoint.
   * 2. Iterates through the list to find a match on 'metadata.resource_id'.
   *
   * WHY IT WAS IMPLEMENTED THIS WAY:
   * **Persistence Guard:** Used during user onboarding to check if a wallet infrastructure already exists before attempting creation.
   */
  public async getWalletGroupId(resourceId: string): Promise<string | null> {
    const config = magicConfig;

    this.context.logger.debug({ resourceId }, 'Searching for Magic Wallet Group ID...');

    const response = await fetch(`${config.url}/wallet_groups`, {
      method: 'GET',
      headers: {
        'x-magic-secret-key': config.secretKey,
      },
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      this.context.logger.debug({ error: errorBody, resourceId }, 'Magic Wallet Group listing raw error');
      this.context.logger.error({ status: response.status, resourceId }, 'Failed to list Magic Wallet Groups');
      throw new Error(`Magic API error ${response.status}`);
    }

    const result = (await response.json()) as MagicRawWalletGroupsListResponse;

    // HOW: Client-side filtering as Magic currently lacks a direct lookup-by-meta API.
    const walletGroup = result.data.find((item) => item.metadata.resource_id === resourceId);

    if (!walletGroup) {
      // WHY: Warning instead of error as 'null' is a valid business outcome (new user).
      this.context.logger.warn({ resourceId }, 'Magic Wallet Group not found for resourceId');
      return null;
    }

    return walletGroup.uuid;
  }
}
