// Application imports
import { Context } from '@framework/interfaces/context'; // Application context containing dependency injection.
import { ITask } from '@framework/interfaces/task'; // Contract for one-off background tasks.

/**
 * ResetSchemasTask
 *
 * An administrative recovery task to purge the Confluent Schema Registry.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Development Agility:** Allows developers to quickly reset the registry state during schema refactoring.
 * 2. **Consistency:** Synchronously clears all versions of all subjects to ensure a clean slate.
 *
 * WARNING: This is a destructive operation. USE WITH EXTREME CAUTION.
 */
export default class ResetSchemasTask implements ITask {
  /**
   * Flag indicating this task does not need access to the primary SQL database.
   */
  public readonly requireDatabase: boolean = false;

  /**
   * Flag indicating this task does not publish events to Kafka.
   */
  public readonly requireDataStreaming: boolean = false;

  /**
   * List of schemas required (none for this task).
   */
  public readonly useSchemas: Array<string> = [];

  /**
   * Task execution logic.
   * Wipes all schemas from the Schema Registry.
   *
   * @param context The application context enriched with config and logger.
   */
  public async handler(context: Context): Promise<void> {
    // Log the start of the cleanup process for traceability.
    context.logger.info('Starting Schema Registry reset task...');

    // Retrieve the Schema Registry URL from the configuration.
    const registryUrl = context.config.data.kafka.schemaRegistryUrl;

    if (!registryUrl) {
      // If the URL is missing, we cannot proceed.
      context.logger.error('KAFKA_SCHEMA_REGISTRY_URL not found in configuration. Aborting task.');
      throw new Error('Schema Registry URL not configured');
    }

    try {
      // 1. Fetch all registered subjects (schema names).
      context.logger.info(`Fetching subjects from ${registryUrl}/subjects...`);
      const subjectsResponse = await fetch(`${registryUrl}/subjects`);

      if (!subjectsResponse.ok) {
        throw new Error(`Failed to fetch subjects: ${subjectsResponse.statusText}`);
      }

      const subjects = (await subjectsResponse.json()) as Array<string>;

      context.logger.info(`Found ${subjects.length} subjects to delete.`);

      // 2. Iterate and delete each subject.
      for (const subject of subjects) {
        context.logger.info(`Deleting subject: ${subject}...`);

        // Perform a hard-delete (clears all versions and the subject itself).
        const deleteResponse = await fetch(`${registryUrl}/subjects/${subject}`, {
          method: 'DELETE',
        });

        if (deleteResponse.ok) {
          context.logger.info(`✅ Subject ${subject} deleted successfully.`);
        } else {
          context.logger.warn(`❌ Failed to delete subject ${subject}: ${deleteResponse.statusText}`);
        }
      }

      context.logger.info('Schema Registry reset task finished successfully.');
    } catch (error: unknown) {
      // Log the error and re-throw to ensure the task runner reports failure.
      context.logger.error({ error }, 'An error occurred while resetting schemas');
      throw error;
    }
  }
}
