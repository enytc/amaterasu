// Module imports
import { promises as fsPromises } from 'fs';
import { glob } from 'glob';
import path from 'path';
import * as pino from 'pino';

const logger = pino.default({ name: 'amaterasu', level: process.env['LOG_LEVEL'] || 'info' });

type LocaleObject = {
  [key: string]: { [key: string]: any };
};

const main = async () => {
  logger.info('Aggregating locales...');

  const localePaths = await glob(`${process.cwd()}/domains/**/locales/*.json`);

  logger.info({ localePaths }, 'Found locale files');

  let localeStorage: LocaleObject = {};

  const mergeWithoutOverwrite = (target: any, source: any): void => {
    for (const key in source) {
      if (source[key] instanceof Object && target[key] !== undefined && target[key] instanceof Object) {
        // Recursively merge nested objects
        mergeWithoutOverwrite(target[key], source[key]);
      } else {
        // Add key only if missing in target
        if (!(key in target)) {
          target[key] = source[key];
        }
      }
    }
  };

  for (const localePath of localePaths) {
    const localeName = path.basename(localePath, '.json');

    logger.info({ localePath }, `Processing file for locale: ${localeName}`);

    const localeFileContent = await import(localePath);

    const dynamicKey = localeName;
    const newLocaleObject: { [key: string]: any } = localeFileContent.default;

    // Initialize the property if it doesn't exist
    if (!localeStorage[dynamicKey]) {
      localeStorage[dynamicKey] = {};
    }

    // Merge without overwriting existing keys (only add missing keys)
    mergeWithoutOverwrite(localeStorage[dynamicKey], newLocaleObject);
  }

  for (const [locale, data] of Object.entries(localeStorage)) {
    // Writing to file
    const jsonString = JSON.stringify(data, null, 2); // pretty-print JSON with 2 spaces

    const finalPath = path.join(process.cwd(), 'locales', `${locale}.json`);

    logger.info(`Writing aggregated locale file to ${finalPath}`);

    await fsPromises.writeFile(finalPath, jsonString, { encoding: 'utf8' });

    logger.info(`Finished writing aggregated locale file to locale: ${locale}`);
  }
};

const globalErrorHandler = (error: Error) => {
  logger.error(error, 'An error occured in the main entrypoint');
};

main().catch(globalErrorHandler);
