// Application imports
import { maskData } from '@framework/helpers/mask-data'; // Utility to sanitize sensitive PII from logs. WHY: Prevents leakage of encryption contexts or secret metadata.
import { Context } from '@framework/interfaces/context'; // Universal execution context. WHY: Essential for logging and environment-driven logic.
import { CreatedWallet, CreatedWalletGroup, CreateWalletOptions, IWalletProvider } from '@shared/adapters/wallet/interface'; // Abstract wallet contract and DTOs. WHY: Defines the schema for our integration.
import { magicConfig } from '@shared/providers/magic/configuration'; // Local Magic environment settings. WHY: Accesses validated API credentials.

/**
 * --- createWalletGroup Types ---
 */

/**
 * MagicRawWalletGroupResponse
 * WHY: Internal interface to map the raw HTTP response from Magic Labs during group creation.
 */
interface MagicRawWalletGroupResponse {
  data: {
    uuid: string; // Machine identifier.
    time_created: number; // Audit timestamp.
    time_updated: number; // Audit timestamp.
    metadata: {
      resource_id: string; // Our internal reference.
    };
  };
}

/**
 * MagicRawWalletGroupsListResponse
 * WHY: Maps the paginated list response from Magic's wallet group management API.
 */
interface MagicRawWalletGroupsListResponse {
  data: Array<{
    uuid: string; // Machine identifier.
    time_created: number; // Audit timestamp.
    time_updated: number; // Audit timestamp.
    metadata: {
      resource_id: string; // Our internal reference.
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
    uuid: string; // Machine identifier.
    time_created: number; // Audit timestamp.
    time_updated: number | null; // Audit timestamp.
    network: string; // e.g., 'mainnet'.
    wallet_group_id: string; // Parent group ID.
    metadata: {
      resource_id: string; // Our internal reference.
    };
    key_type: string; // Cryptographic algorithm (e.g., ECDSA).
    public_address: string; // EVM address.
    recovery_key: string; // Encrypted recovery material.
    access_key: string; // Encrypted access material.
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
  private readonly context: Context; // Ref to global context. WHY: Mandatory for traceable operations.

  /**
   * constructor
   * WHY: Injects context to enable structured logging of wallet life-cycle events.
   */
  constructor(context: Context) {
    // HOW: Assign the core application context to the local instance.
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
   * **Organization:** Wallet groups allow us to group wallets by user or entity for logical isolation.
   */
  public async createWalletGroup(resourceId: string): Promise<CreatedWalletGroup> {
    // HOW: Retrieve credentials via the lazy-loaded configuration proxy.
    const config = magicConfig;

    // HOW: Trace the group creation intent.
    this.context.logger.debug({ resourceId }, 'Creating Magic Wallet Group');

    // HOW: Execute the remote call to Magic's provisioning API.
    const response = await fetch(`${config.url}/wallet_group`, {
      method: 'POST', // WHY: Resource creation requires state mutation.
      headers: {
        'Content-Type': 'application/json', // WHY: Standard protocol.
        'x-magic-secret-key': config.secretKey, // WHY: Authenticates the request with Magic's management API.
      },
      body: JSON.stringify({
        metadata: {
          resource_id: resourceId, // HOW: Link Magic's UUID to our internal resource ID.
        },
      }),
    });

    // HOW: Handle non-2xx responses.
    if (!response.ok) {
      // HOW: Parse the error payload for debugging.
      const errorBody = await response.json().catch(() => ({}));

      // WHY: Standardizing error logs for faster incident response.
      // HOW: Log technical details to the debug stream.
      this.context.logger.debug({ error: errorBody }, 'Magic Wallet Group creation raw error body');
      // HOW: Log a summary error to the execution log.
      this.context.logger.error({ status: response.status, resourceId }, 'Magic Wallet Group creation failed');

      // WHY: Stop execution to prevent inconsistent state.
      throw new Error(`Magic API error ${response.status}`);
    }

    // HOW: Unpack and map the successful response into our internal DTO.
    const result = (await response.json()) as MagicRawWalletGroupResponse;
    const { data } = result;

    // WHY: Returns the persistent group identifier.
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
    // HOW: Ensure configuration is loaded.
    const config = magicConfig;
    // HOW: Default network selection.
    const network = 'mainnet'; // WHY: We default to mainnet for all custodial wallet provisioning.

    // HOW: Audit the wallet creation attempt.
    this.context.logger.debug({ options: maskData(options), network }, 'Creating Magic Wallet');

    // HOW: Call the wallet generator endpoint.
    const response = await fetch(`${config.url}/wallet`, {
      method: 'POST', // WHY: Creation requires stateful generation.
      headers: {
        'Content-Type': 'application/json',
        'x-magic-secret-key': config.secretKey,
      },
      body: JSON.stringify({
        encryption_context: options.encryptionContext, // HOW: TEE-level encryption guard.
        network, // HOW: Specifies the blockchain target.
        wallet_group_id: options.walletGroupId, // HOW: Chains the wallet to its parent group.
        metadata: {
          resource_id: options.resourceId, // HOW: Internal identifier mapping.
        },
      }),
    });

    // HOW: Check for operation failure.
    if (!response.ok) {
      // HOW: Decode the vendor error message.
      const errorBody = await response.json().catch(() => ({}));

      // WHY: Detailed technical logging for developers, clean error message for consumers.
      // HOW: Log deep failure details to debug.
      this.context.logger.debug({ error: errorBody, options: maskData(options) }, 'Magic Wallet creation raw error details');
      // HOW: Log a clean ERROR level message with the resource context.
      this.context.logger.error({ status: response.status, resourceId: options.resourceId }, 'Magic Wallet creation failed');

      // WHY: Ensures the system doesn't return partially valid wallet data.
      throw new Error(`Magic API error ${response.status}`);
    }

    // HOW: Unpack the successful response from the vendor.
    const result = (await response.json()) as MagicRawWalletResponse;
    const { data } = result;

    // WHY: Maps the vendor's TEE-generated data to our standardized domain model.
    return {
      id: data.uuid, // WHY: Identifying ID in Magic's system.
      publicAddress: data.public_address, // WHY: The blockchain address for transfers.
      network: data.network, // WHY: Confirmation of the target network.
      walletGroupId: data.wallet_group_id, // WHY: Confirmation of the parent group.
      accessKey: data.access_key, // WHY: Encrypted key for session management.
      recoveryKey: data.recovery_key, // WHY: Encrypted key for wallet restoration.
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
    // HOW: Access credentials.
    const config = magicConfig;

    // HOW: Trace the lookup intent.
    this.context.logger.debug({ resourceId }, 'Searching for Magic Wallet Group ID...');

    // HOW: Execute a paginated list request.
    const response = await fetch(`${config.url}/wallet_groups`, {
      method: 'GET', // WHY: Information retrieval is a read-only idempotent operation.
      headers: {
        'x-magic-secret-key': config.secretKey, // WHY: Authorized access only.
      },
    });

    // HOW: Handle API communication failures.
    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      this.context.logger.debug({ error: errorBody, resourceId }, 'Magic Wallet Group listing raw error');
      this.context.logger.error({ status: response.status, resourceId }, 'Failed to list Magic Wallet Groups');
      throw new Error(`Magic API error ${response.status}`);
    }

    // HOW: Parse the group list.
    const result = (await response.json()) as MagicRawWalletGroupsListResponse;

    // HOW: Perform client-side filtering. WHY: Magic currently lacks a direct server-side lookup-by-metadata API.
    const walletGroup = result.data.find((item) => item.metadata.resource_id === resourceId);

    // HOW: Handle the 'Not Found' case gracefully.
    if (!walletGroup) {
      // WHY: Warning instead of error as 'null' is a valid business outcome (indicates a new user).
      this.context.logger.warn({ resourceId }, 'Magic Wallet Group not found for resourceId');
      return null;
    }

    // WHY: Returns the identified UUID for subsequent provisioning.
    return walletGroup.uuid;
  }
}
