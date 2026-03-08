/**
 * IDomainConfiguration Interface
 *
 * Defines the contract for email communication settings.
 */
export interface IDomainConfiguration {}

/**
 * Domain Configuration
 *
 * HOW IT WORKS: Exports a configuration object for the email domain.
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Channel Isolation:** Keeps email-specific provider settings separate from push notifications.
 */
export const domainConfig: IDomainConfiguration = {};
