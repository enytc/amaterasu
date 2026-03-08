/**
 * IDomainConfiguration Interface
 *
 * Defines the contract for user portfolio allocation settings.
 */
export interface IDomainConfiguration {}

/**
 * Domain Configuration
 *
 * HOW IT WORKS: Exports a configuration object for the allocations domain.
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Risk Isolation:** Keeps allocation-specific parameters (e.g., minimums, caps) separate from trading logic.
 */
export const domainConfig: IDomainConfiguration = {};
