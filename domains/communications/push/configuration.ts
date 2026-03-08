/**
 * IDomainConfiguration Interface
 *
 * Defines the contract for push notification communication settings.
 */
export interface IDomainConfiguration {}

/**
 * Domain Configuration
 *
 * HOW IT WORKS: Exports a configuration object for the push domain.
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Channel Isolation:** Keeps push-specific provider settings (e.g., Firebase/APNs) separate from email logic.
 */
export const domainConfig: IDomainConfiguration = {};
