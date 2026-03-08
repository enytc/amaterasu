// Application imports
import configurations from '@config/configuration'; // Import global configuration for dynamic limits.

// Module imports
import { VaultStrategyType } from '@prisma/client'; // Import enum for strategy validation.
import * as z from 'zod'; // Zod for schema definition and validation.

/**
 * CreateVaultValidation Schema
 *
 * Defines the validation rules for initiating a custodial wallet and vault.
 * HOW IT WORKS:
 * - 'period': Must be a positive integer within the limits defined in the global configuration.
 * - 'strategy': Must be one of the predefined StrategyType enum values (STABILITY, WEALTH).
 */
export const CreateVaultValidation = z.object({
  period: z.number().int().positive().min(configurations.business.vault.min).max(configurations.business.vault.max),
  strategy: z.enum(Object.values(VaultStrategyType) as [string, ...string[]]),
  idempotencyKey: z.uuidv7().optional(),
});
