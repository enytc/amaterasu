// Application imports
import { throwGraphQLError } from '@framework/helpers/throw-graphql-error'; // Helper for standardizing errors.
import { IResolverContext } from '@framework/interfaces/graphql'; // Typed context for resolvers.

// Module imports
import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils'; // Tools for schema manipulation.
import { defaultFieldResolver, GraphQLFieldConfig, GraphQLSchema } from 'graphql'; // Core GraphQL types.

/**
 * Directive Transformer Factory
 *
 * HOW IT WORKS:
 * Schema Directives in GraphQL tools (v8+) are implemented as schema transformers.
 * This factory function takes a schema, iterates over every field, and checks for a specific directive.
 * If found, it wraps the field's `resolve` function with a `validationFn`.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Declarative Security:** Directives allow us to define auth requirements directly in the schema
 *    (SDL), keeping the API contract and security rules co-located (e.g., `@requiresAuth`).
 * 2. **Dry Code:** Resolvers don't need to manually call `checkAuth()`. The logic is injected automatically.
 * 3. **Separation of Concerns:** Authentication logic lives in the framework layer, while business logic
 *    lives in the resolvers.
 *
 * @param directiveName - The name of the directive in the schema (e.g. 'requiresAuth').
 * @param validationFn - The logic to run before the resolver. Should throw if validation fails.
 */
function createDirectiveTransformer(directiveName: string, validationFn: (context: IResolverContext, directiveArgs: Record<string, any>) => void | Promise<void>) {
  return (schema: GraphQLSchema): GraphQLSchema => {
    return mapSchema(schema, {
      [MapperKind.OBJECT_FIELD]: (fieldConfig: GraphQLFieldConfig<any, any>) => {
        // Check if the field has the directive
        const directive = getDirective(schema, fieldConfig, directiveName)?.[0];

        if (directive) {
          // Capture the original resolver (or default if none exists)
          const { resolve = defaultFieldResolver } = fieldConfig;

          // Wrap the resolver
          fieldConfig.resolve = async function (source, args, context: IResolverContext, info) {
            // Run the validation logic (Auth checks, RBAC, etc.)
            await validationFn(context, directive);
            // If valid, proceed to the original resolver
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
 * Ensures that the request has a valid authenticated user context.
 * The `currentUser` object is populated by the `authenticate` middleware in the server setup.
 */
export const authDirectiveTransformer = createDirectiveTransformer('requiresAuth', (context) => {
  const { currentUser } = context.context;

  if (!currentUser?.id) {
    throwGraphQLError({
      message: 'You must be authenticated to access this resource',
      code: 'UNAUTHENTICATED',
      type: 'AUTHENTICATION_ERROR',
      displayable: true,
    });
  }
});

/**
 * @requiresRole(role: Role) Transformer
 *
 * Implements Role-Based Access Control (RBAC).
 * Checks if the authenticated user's role matches the required role specified in the directive argument.
 * Implicitly requires authentication first.
 */
export const roleDirectiveTransformer = createDirectiveTransformer('requiresRole', (context, args) => {
  const { currentUser } = context.context;
  const userRole = currentUser?.role;

  // 1. Check Authentication
  if (!currentUser?.id || !userRole) {
    throwGraphQLError({
      message: 'You must be authenticated to access this resource',
      code: 'UNAUTHENTICATED',
      type: 'AUTHENTICATION_ERROR',
      displayable: true,
    });
  }

  // 2. Check Authorization (Role)
  const requiredRole = args['role'];

  if (userRole !== requiredRole) {
    throwGraphQLError({
      message: 'You do not have permission to access this resource',
      code: 'FORBIDDEN',
      type: 'AUTHORIZATION_ERROR',
      displayable: true,
    });
  }
});
