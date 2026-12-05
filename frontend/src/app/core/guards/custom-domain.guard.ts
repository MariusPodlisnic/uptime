import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

const STANDARD_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\.0\.0\.1$/,
  /^0\.0\.0\.0$/,
  /^\d{1,3}(\.\d{1,3}){3}$/,
  /^app\./i,
  /^console\./i,
  /^uptimepulse\./i,
];

/**
 * Enables zero-config multi-tenant custom domain / subdomain routing:
 * when visitors hit a mapped custom status domain (e.g. status.acme.dev or
 * acme-corp.status.example) at "/", automatically render the unauthenticated
 * PublicStatusComponent resolved via Hostname instead of the admin console login.
 */
export const customDomainGuard: CanActivateFn = () => {
  const router = inject(Router);
  const hostname = window.location.hostname;
  const isStandardConsoleHost = STANDARD_HOST_PATTERNS.some((pattern) => pattern.test(hostname));
  if (!isStandardConsoleHost && hostname.includes('.')) {
    return router.createUrlTree(['/custom-status'], { queryParams: { host: hostname } });
  }
  return true;
};
