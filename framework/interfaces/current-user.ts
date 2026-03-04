import { Role } from '@prisma/client';

/**
 * ICurrentUser Interface
 *
 * Represents the authenticated user's context extracted from the JWS token.
 * This object is attached to the request context and used for authorization.
 */
export interface ICurrentUser {
  /**
   * The raw JWS token string.
   * Useful for forwarding the token to downstream services if needed.
   */
  readonly token?: string;

  /**
   * The unique user identifier (Subject 'sub' from the JWT).
   */
  readonly id?: string;

  /**
   * The user's role (extracted from the 'role' claim in the JWT).
   * Used for RBAC (Role-Based Access Control).
   */
  readonly role?: Role;
}
