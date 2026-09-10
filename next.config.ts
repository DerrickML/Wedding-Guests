import type { NextConfig } from 'next';

const production = process.env.NODE_ENV === 'production';
const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['proper-lockfile', 'exceljs'],
  outputFileTracingExcludes: { '*': ['./data/**/*', './backups/**/*', './.qa/**/*', './test-results/**/*', './data.example/**/*'] },
  async headers() {
    return [{source: '/:path*', headers: [
      {key: 'X-Content-Type-Options', value: 'nosniff'},
      {key: 'X-Frame-Options', value: 'DENY'},
      {key: 'Referrer-Policy', value: 'same-origin'},
      {key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()'},
      {key: 'Content-Security-Policy', value: `default-src 'self'; script-src 'self' 'unsafe-inline' ${production ? '' : "'unsafe-eval'"}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`},
      ...(production ? [{key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains'}] : [])
    ]}, {source: '/sw.js', headers: [{key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate'}, {key: 'Service-Worker-Allowed', value: '/'}]}];
  }
};
export default config;
