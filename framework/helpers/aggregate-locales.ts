// Module imports
import { promises as fsPromises } from 'fs'; // Import the promisified filesystem module to perform non-blocking I/O operations (read/write).
import { glob } from 'glob'; // Import glob to perform pattern-based file searching across the domain and framework directories.
import path from 'path'; // Import path to handle cross-platform file path resolution and manipulation.
import * as pino from 'pino'; // Import pino for highly performant, structured logging of the aggregation process.

// Initialize logger
// WHY: Provides visibility into the build-time aggregation process, helpful for debugging missing or malformed locale files.
const logger = pino.default({ name: 'aggregate-locales', level: process.env['LOG_LEVEL'] || 'info' });

// Type definitions for internal locale objects.
type LocaleObject = {
  [key: string]: any;
};

/**
 * mergeWithoutOverwrite Function
 *
 * Recursively merges translation objects while preserving existing keys (First-one-wins).
 *
 * HOW IT WORKS:
 * 1. Iterates through the source object's keys.
 * 2. If a key points to a nested object, it recurses.
 * 3. Otherwise, it only adds the key-value pair to the target if it doesn't already exist.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Conflict Resolution:** In a modular architecture, multiple domains might define the same locale key. This strategy ensures the framework or the first-loaded domain takes precedence.
 * 2. **Deep Merging:** Standard `Object.assign` is shallow, which would destroy nested translation structures (e.g., `domains.auth.errors`).
 *
 * @param target The target object to merge into.
 * @param source The source object to merge from.
 */
const mergeWithoutOverwrite = (target: LocaleObject, source: LocaleObject): void => {
  for (const key in source) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key]) && target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
      // Recursively merge nested objects to preserve hierarchy.
      mergeWithoutOverwrite(target[key], source[key]);
    } else {
      // Add key only if missing in target to prevent accidental overrides from conflicting domains.
      if (!(key in target)) {
        target[key] = source[key];
      }
    }
  }
};

/**
 * Main Aggregation Script
 *
 * HOW IT WORKS:
 * 1. Scans the `/domains` and `/framework` folders for all `locales/*.json` files.
 * 2. Groups them by locale name (e.g., 'en', 'pt').
 * 3. Merges them into a single comprehensive object per locale.
 * 4. Outputs the finished files to the root `/locales` directory.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * 1. **Modular Locales:** Allows developers to keep translations close to the business logic (in the domain folder) while still serving a single file to the i18n engine.
 * 2. **Build-Time Optimization:** Pre-aggregating these files on startup (or build) reduces runtime overhead of searching and merging files on every request.
 */
const main = async () => {
  try {
    logger.info('Aggregating locales...');

    // Find all locale files using glob patterns.
    const localePaths = await glob(path.join(process.cwd(), '{domains,framework}/**/locales/*.json'));

    logger.info({ count: localePaths.length }, 'Found locale files');

    // Temporal storage for aggregated locale data.
    const localeStorage: LocaleObject = {};

    for (const localePath of localePaths) {
      // Extract the locale name from the filename (e.g., 'en-US.json' -> 'en-US').
      const localeName = path.basename(localePath, '.json');

      logger.debug({ localePath }, `Processing file for locale: ${localeName}`);

      try {
        // Read and parse the JSON content of the locale file.
        const fileContent = await fsPromises.readFile(localePath, 'utf-8');
        const newLocaleObject = JSON.parse(fileContent);

        // Initialize the locale bucket if it's the first time seeing this language.
        if (!localeStorage[localeName]) {
          localeStorage[localeName] = {};
        }

        // Merge the domain-specific data into the global storage.
        mergeWithoutOverwrite(localeStorage[localeName], newLocaleObject);
      } catch (error) {
        // Log a warning for malformed files but continue processing others to ensure maximum availability.
        logger.warn({ error, localePath }, 'Failed to process locale file');
      }
    }

    // Persist the aggregated data back to disk.
    for (const [locale, data] of Object.entries(localeStorage)) {
      const jsonString = JSON.stringify(data, null, 2); // Pretty-print for easier manual inspection and debugging.
      const finalPath = path.join(process.cwd(), 'locales', `${locale}.json`);

      logger.info(`Writing aggregated locale file to ${finalPath}`);

      // Write the file using UTF-8 encoding as required by JSON standards.
      await fsPromises.writeFile(finalPath, jsonString, { encoding: 'utf8' });
    }

    logger.info('Locale aggregation complete');
  } catch (error) {
    // Fatal error: aggregation failed, which would break translations. Exit with error code.
    logger.error(error, 'An error occurred during locale aggregation');
    process.exit(1);
  }
};

// Execute the aggregation.
main();
