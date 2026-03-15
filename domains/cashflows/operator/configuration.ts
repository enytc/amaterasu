/**
 * IDomainConfiguration Interface
 *
 * Defines the contract for Operator domain settings within cashflows.
 */
export interface IDomainConfiguration {}

/**
 * Domain Configuration
 *
 * HOW IT WORKS:
 * Exports a configuration object for the Operator domain.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Separation of Concerns:** Isolates fiat operator specific parameters from other cashflow domains.
 */
export const domainConfig: IDomainConfiguration = {};
