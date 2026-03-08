// Module imports
import { Role } from '@prisma/client'; // Import the Role enum from Prisma to ensure type-safe authorization checks against the database schema.

/**
 * ICurrentUser Interface
 *
 * Represents the identity and security context of the authenticated user performing a request.
 *
 * HOW IT WORKS:
 * 1. The security middleware (JWS) extracts these claims from the validated token.
 * 2. This object is attached to the `Context` for use in business logic and authorization.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Secure by Default:** By extracting only what's in the signed token, we avoid unnecessary database lookups for identity in every request.
 * 2. **Role-Based Access Control (RBAC):** Providing the `Role` directly enables clean, declarative permission checks at the implementation level.
 * 3. **Tracing:** Carrying the `id` allows the system to audit who performed which action across all logs and database records.
 */
export interface ICurrentUser {
  /**
   * The raw JWS token string.
   * WHY: Useful for forwarding the token to downstream microservices to maintain the identity chain (impersonation/delegation).
   */
  readonly token?: string;

  /**
   * The unique user identifier (Subject 'sub' from the JWT).
   * WHY: The primary key used to associate the current execution session with a persistent user record.
   */
  readonly id?: string;

  /**
   * The user's role (extracted from the 'role' claim in the JWT).
   * WHY: Central to the authorization engine for determining access levels (e.g., ADMIN vs USER).
   */
  readonly role?: Role;
}
