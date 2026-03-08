// Application imports
import { maskData } from '@framework/helpers/mask-data';
import { Context } from '@framework/interfaces/context';
import { CreatedWallet, CreatedWalletGroup, CreateWalletOptions, IWalletProvider } from '@shared/adapters/wallet/interface';
import { magicConfig } from '@shared/providers/magic/configuration';

/**
 * --- createWalletGroup Types ---
 */

/**
 * MagicRawWalletGroupResponse Interface
 *
 * Internal representation of the raw response from Magic Wallet Group API.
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
 * MagicRawWalletGroupsListResponse Interface
 *
 * Internal representation of the raw response from Magic Wallet Groups List API.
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
 * MagicRawWalletResponse Interface
 *
 * Internal representation of the raw response from Magic Wallet API.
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
 * MagicProvider Class
 *
 * Implements interactions with Magic Labs API (TEE).
 * Handles Wallet Group and Wallet management.
 */
export class MagicProvider implements IWalletProvider {
  /**
   * Application context for configuration access and logging.
   */
  private readonly context: Context;

  /**
   * Initializes the Magic provider.
   *
   * @param context The application context containing Magic configuration.
   */
  constructor(context: Context) {
    this.context = context;
  }

  /**
   * Creates a new Wallet Group in Magic TEE.
   *
   * @param resourceId The customer-provided resource ID for the wallet group.
   * @returns A promise resolving to the created wallet group details.
   */
  public async createWalletGroup(resourceId: string): Promise<CreatedWalletGroup> {
    const config = magicConfig;

    this.context.logger.debug({ resourceId }, 'Creating Magic Wallet Group');

    // Make the request to Magic Labs API
    const response = await fetch(`${config.url}/wallet_group`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-magic-secret-key': config.secretKey,
      },
      body: JSON.stringify({
        metadata: {
          resource_id: resourceId,
        },
      }),
    });

    // Handle error responses from the API
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      // Security: errorBody might contain traces of the request payload. Mask or debug log.
      this.context.logger.debug({ error: errorBody }, 'Magic Wallet Group creation raw error body');
      this.context.logger.error({ status: response.status, resourceId }, 'Magic Wallet Group creation failed');
      throw new Error(`Magic API error ${response.status}`);
    }

    // Parse and return the successful response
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
   * Creates a new Wallet in Magic TEE.
   *
   * @param options Configuration for the new wallet.
   * @returns A promise resolving to the created wallet details.
   */
  public async createWallet(options: CreateWalletOptions): Promise<CreatedWallet> {
    const config = magicConfig;
    const network = 'mainnet';

    this.context.logger.debug({ options: maskData(options), network }, 'Creating Magic Wallet');

    // Make the request to Magic Labs API
    const response = await fetch(`${config.url}/wallet`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-magic-secret-key': config.secretKey,
      },
      body: JSON.stringify({
        encryption_context: options.encryptionContext,
        network,
        wallet_group_id: options.walletGroupId,
        metadata: {
          resource_id: options.resourceId,
        },
      }),
    });

    // Handle error responses from the API
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      // Security: options contains encryptionContext. MUST be masked.
      this.context.logger.debug({ error: errorBody, options: maskData(options) }, 'Magic Wallet creation raw error details');
      this.context.logger.error({ status: response.status, resourceId: options.resourceId }, 'Magic Wallet creation failed');
      throw new Error(`Magic API error ${response.status}`);
    }

    // Parse and return the successful response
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
   * Retrieves the wallet group ID for a specific resource ID from Magic TEE.
   *
   * @param resourceId The customer-provided resource ID to search for.
   * @returns A promise resolving to the wallet group UUID if found, otherwise null.
   */
  public async getWalletGroupId(resourceId: string): Promise<string | null> {
    const config = magicConfig;

    this.context.logger.debug({ resourceId }, 'Searching for Magic Wallet Group ID...');

    // Make the request to Magic Labs API
    const response = await fetch(`${config.url}/wallet_groups`, {
      method: 'GET',
      headers: {
        'x-magic-secret-key': config.secretKey,
      },
    });

    // Handle error responses from the API
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      this.context.logger.debug({ error: errorBody, resourceId }, 'Magic Wallet Group listing raw error');
      this.context.logger.error({ status: response.status, resourceId }, 'Failed to list Magic Wallet Groups');
      throw new Error(`Magic API error ${response.status}`);
    }

    // Parse and find the wallet group by resource_id
    const result = (await response.json()) as MagicRawWalletGroupsListResponse;
    const walletGroup = result.data.find((item) => item.metadata.resource_id === resourceId);

    if (!walletGroup) {
      this.context.logger.warn({ resourceId }, 'Magic Wallet Group not found for resourceId');
      return null;
    }

    return walletGroup.uuid;
  }
}
