// Module imports
import { promises as fsPromises } from 'fs';
import { glob } from 'glob';
import path from 'path';
import * as pino from 'pino';

// Initialize logger
const logger = pino.default({ name: 'aggregate-locales', level: process.env['LOG_LEVEL'] || 'info' });

// Type definitions
type LocaleObject = {
  [key: string]: any;
};

/**
 * Merges source object into target object without overwriting existing keys.
 * Recursively merges nested objects.
 *
 * @param target The target object to merge into
 * @param source The source object to merge from
 */
const mergeWithoutOverwrite = (target: LocaleObject, source: LocaleObject): void => {
  for (const key in source) {
    if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key]) && target[key] && typeof target[key] === 'object' && !Array.isArray(target[key])) {
      // Recursively merge nested objects
      mergeWithoutOverwrite(target[key], source[key]);
    } else {
      // Add key only if missing in target (First-one-wins strategy)
      if (!(key in target)) {
        target[key] = source[key];
      }
    }
  }
};

const main = async () => {
  try {
    logger.info('Aggregating locales...');

    // Find all locale files in both domains and framework directories
    const localePaths = await glob(path.join(process.cwd(), '{domains,framework}/**/locales/*.json'));

    logger.info({ count: localePaths.length }, 'Found locale files');

    const localeStorage: LocaleObject = {};

    for (const localePath of localePaths) {
      const localeName = path.basename(localePath, '.json');

      logger.debug({ localePath }, `Processing file for locale: ${localeName}`);

      try {
        const fileContent = await fsPromises.readFile(localePath, 'utf-8');
        const newLocaleObject = JSON.parse(fileContent);

        // Initialize the locale bucket if it doesn't exist
        if (!localeStorage[localeName]) {
          localeStorage[localeName] = {};
        }

        // Merge the new locale data into the storage
        mergeWithoutOverwrite(localeStorage[localeName], newLocaleObject);
      } catch (error) {
        logger.warn({ error, localePath }, 'Failed to process locale file');
      }
    }

    // Write aggregated files
    for (const [locale, data] of Object.entries(localeStorage)) {
      const jsonString = JSON.stringify(data, null, 2); // Pretty-print with 2 spaces
      const finalPath = path.join(process.cwd(), 'locales', `${locale}.json`);

      logger.info(`Writing aggregated locale file to ${finalPath}`);

      await fsPromises.writeFile(finalPath, jsonString, { encoding: 'utf8' });
    }

    logger.info('Locale aggregation complete');
  } catch (error) {
    logger.error(error, 'An error occurred during locale aggregation');
    process.exit(1);
  }
};

main();
