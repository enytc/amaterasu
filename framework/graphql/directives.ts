// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error'; // Infrastructure helper to standardize GraphQL error formats across the gateway.
import { IResolverContext } from '@framework/interfaces/graphql'; // Typed context interface specifically for GraphQL resolvers and transformers.

// Module imports
import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils'; // Essential utilities for programmatically traversing and modifying GraphQL schemas.
import { defaultFieldResolver, GraphQLFieldConfig, GraphQLSchema } from 'graphql'; // Core GraphQL types for building and extending schema definitions.

/**
 * createDirectiveTransformer
 *
 * A higher-order factory function to create schema transformers for custom directives.
 *
 * HOW IT WORKS:
 * 1. Takes the target 'directiveName' and a 'validationFn' as input.
 * 2. Returns a transformation function that uses 'mapSchema' to walk through the entire schema.
 * 3. Identifies fields tagged with the directive and wraps their 'resolve' function.
 * 4. The wrapper runs the validation logic BEFORE executing the original business resolver.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Cross-Cutting Concerns:** Directives are perfect for authentication and authorization as they allow rules to be declared at the schema level.
 * 2. **Dryness:** Individual resolvers are kept "clean" of generic authorization checks, reducing boilerplate and risk of omission.
 * 3. **Extensibility:** This factory pattern makes it trivial to add new directives (e.g., '@cache', '@deprecated', '@upper') using a consistent logic flow.
 *
 * @param directiveName - The literal name of the directive (without the '@').
 * @param validationFn - The logic to execute; should throw a formatted GraphQL error on failure.
 * @returns A schema transformer function compatible with 'makeExecutableSchema'.
 */
function createDirectiveTransformer(directiveName: string, validationFn: (context: IResolverContext, directiveArgs: Record<string, any>) => void | Promise<void>) {
  // WHY: We return a closure that takes the schema and returns a modified version of it.
  return (schema: GraphQLSchema): GraphQLSchema => {
    // Map the schema to inject our custom logic.
    return mapSchema(schema, {
      /**
       * OBJECT_FIELD Mapper
       *
       * WHY: This mapper allows us to intercept every field definition on every object type (Query, Mutation, etc.).
       */
      [MapperKind.OBJECT_FIELD]: (fieldConfig: GraphQLFieldConfig<any, any>) => {
        // Retrieve directive arguments if the directive exists on this specific field.
        const directive = getDirective(schema, fieldConfig, directiveName)?.[0];

        // Guard: If the directive isn't present, return the original config unmodified.
        if (directive) {
          // WHY: We must capture the existing resolver to call it after our validation.
          const { resolve = defaultFieldResolver } = fieldConfig;

          // Replace the original resolver with our instrumented wrapper.
          fieldConfig.resolve = async function (source, args, context: IResolverContext, info) {
            // HOW: Execute the validation function provided to the factory.
            await validationFn(context, directive);

            // WHY: If validation passes (doesn't throw), proceed with the original business logic.
            return resolve(source, args, context, info);
          };

          return fieldConfig;
        }
      },
    });
  };
}

/**
 * @requiresAuth Transformer
 *
 * Enforces a strict authentication check on the tagged field.
 *
 * HOW: Checks the 'currentUser' property in the context, which is populated during the request lifecycle.
 * WHY: This is our primary security guard. It ensures that only identified users can reach protected resolvers.
 */
export const authDirectiveTransformer = createDirectiveTransformer('requiresAuth', (context: IResolverContext) => {
  // Extract user context injected by the 'authenticate' middleware.
  const { currentUser } = context.context;

  // Guard: Fail fast if no valid user ID is present in the session/token context.
  if (!currentUser?.id) {
    throwGraphQLError({
      message: 'You must be authenticated to access this resource',
      code: 'UNAUTHENTICATED',
      type: 'AUTHENTICATION_ERROR',
      displayable: true, // WHY: Informs the frontend that a login/refresh is required.
    });
  }
});

/**
 * @requiresRole(role: Role) Transformer
 *
 * Enforces Role-Based Access Control (RBAC) at the field level.
 *
 * HOW: Compares the user's assigned role with the 'role' argument provided in the SDL.
 * WHY: Enables granular access management for administrative or restricted operations (e.g., '@requiresRole(role: ADMIN)').
 */
export const roleDirectiveTransformer = createDirectiveTransformer('requiresRole', (context: IResolverContext, args: Record<string, any>) => {
  // Rely on the shared 'currentUser' context.
  const { currentUser } = context.context;
  const userRole = currentUser?.role;

  /**
   * Step 1: Authentication Check.
   * WHY: A role is meaningless without an identified user.
   */
  if (!currentUser?.id || !userRole) {
    throwGraphQLError({
      message: 'You must be authenticated to access this resource',
      code: 'UNAUTHENTICATED',
      type: 'AUTHENTICATION_ERROR',
      displayable: true,
    });
  }

  /**
   * Step 2: Role Comparison.
   * HOW: We extract the 'role' argument from the 'args' object populated by 'getDirective'.
   */
  const requiredRole = args['role'];

  // Guard: Prevent access if the user's role does not match the directive's requirements.
  if (userRole !== requiredRole) {
    throwGraphQLError({
      message: 'You do not have permission to access this resource',
      code: 'FORBIDDEN',
      type: 'AUTHORIZATION_ERROR',
      displayable: true, // WHY: Provides clear feedback to the user about missing permissions.
    });
  }
});
