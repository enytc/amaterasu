/**
 * Production-Grade esbuild Configuration
 * ======================================
 * This script serves as the centralized build pipeline for Amaterasu.
 * It compiles, bundles, and optimizes the application for production deployment.
 *
 * Key Features:
 * - Environment awareness (Dev vs Prod optimizations)
 * - Source map generation and Sentry integration
 * - Automatic cleanup of previous build artifacts
 * - Native node module handling (.node files)
 */

import { sentryEsbuildPlugin } from '@sentry/esbuild-plugin'; // WHY: Injects source maps/releases into Sentry for observability.
import * as esbuild from 'esbuild'; // WHY: High-performance bundler for standardizing build artifacts.
import { readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises'; // WHY: Safe deletion of previous build folders.
import { join } from 'node:path';

const isProduction = process.env.NODE_ENV === 'production';
const outdir = 'dist';

export async function main() {
  try {
    console.log(`\n🚀 Starting Amaterasu build pipeline...`);
    console.log(`📦 Mode: ${isProduction ? 'Production' : 'Development'}`);

    // Step 1: Clean previous build artifacts
    console.log(`🧹 Cleaning output directory (${outdir})...`);
    await rm(outdir, { recursive: true, force: true });

    // Step 2: Configure esbuild
    const options: esbuild.BuildOptions = {
      // Entry points for the application and Sentry instrumentation
      entryPoints: ['index.ts', 'instrument.ts'],

      // Output configuration
      outdir,
      bundle: true,
      platform: 'node',
      target: 'node22', // Target Node 22 LTS explicitly

      // Optimization
      minify: isProduction,
      treeShaking: true,

      // Source Maps: Crucial for production error tracking via Sentry
      sourcemap: true, // WHY: Resolves minified production stack traces to original TypeScript source.
      sourcesContent: !isProduction, // WHY: Hide source code strings in prod sourcemaps for security and smaller footprint.

      // Dependency Management
      // We externalize specific native modules that cannot be bundled safely
      external: ['@sentry/profiling-node'],

      // Loaders for non-JS/TS files
      loader: {
        '.node': 'file',
      },

      // Formatting and logging
      logLevel: 'info',
      color: true,

      plugins: [],
    };

    // Step 3: Sentry Integration (Optional, based on environment)
    // Only inject Sentry plugin if the auth token is present (typically in CI/CD)
    if (process.env.SENTRY_AUTH_TOKEN) {
      console.log('🛡️  Sentry configuration detected. Enabling source map upload...');

      const packageJson = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));

      options.plugins?.push(
        sentryEsbuildPlugin({
          org: process.env.SENTRY_ORG,
          project: process.env.SENTRY_PROJECT,
          authToken: process.env.SENTRY_AUTH_TOKEN,
          release: {
            name: process.env.SENTRY_RELEASE || packageJson.version || '1.0.0',
          },
          sourcemaps: {
            assets: [join(outdir, '**', '*')],
            // Optional: delete sourcemaps after upload so they are not shipped to production environments
            filesToDeleteAfterUpload: isProduction ? [join(outdir, '**', '*.map')] : undefined,
          },
        }),
      );
    }

    // Step 4: Execute the build
    const startTime = performance.now();
    await esbuild.build(options);
    const endTime = performance.now();

    console.log(`\n✅ Build completed successfully in ${Math.round(endTime - startTime)}ms!`);
  } catch (error) {
    console.error('\n❌ Build pipeline failed!');
    console.error(error);
    process.exit(1);
  }
}

main();
