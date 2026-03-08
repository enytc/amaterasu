/**
 * formatToServicePath Helper
 *
 * Converts a logical dot-notation service name into a physical file system path.
 *
 * HOW IT WORKS:
 * 1. Replaces all instances of '.' with '/'.
 * 2. Example: 'domains.system.protos.hello' becomes 'domains/system/protos/hello'.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Convention:** Uses dot-notation for configuration and logical addressing (Clean Code), while the OS requires slashes for file access.
 * 2. **Simplicity:** A single regex replace is highly performant and easy to maintain.
 *
 * @param serviceName The logical service identifier.
 * @returns The transformed file system path segment.
 */
export const formatToServicePath = (serviceName: string): string => {
  return serviceName.replace(/\./g, '/');
};

/**
 * formatToServiceName Helper
 *
 * The inverse of formatToServicePath; converts a file path back into a logical service name.
 *
 * HOW IT WORKS:
 * 1. Replaces all instances of '/' with '.'.
 * 2. Example: 'domains/system/protos/hello' becomes 'domains.system.protos.hello'.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Consistency:** Ensures we can bi-directionally translate between the environment's logical view and the physical storage.
 *
 * @param serviceName The physical path segment.
 * @returns The logical service identifier.
 */
export const formatToServiceName = (serviceName: string): string => {
  return serviceName.replace(/\//g, '.');
};
