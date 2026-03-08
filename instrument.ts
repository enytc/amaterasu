// Error Reporting
import { initializeErrorReporter } from '@framework/dependencies/error-reporter'; // WHY: Early initialization is critical to catch startup crashes.

// HOW: Hooks into the runtime before any application logic to ensure full coverage.
initializeErrorReporter();
