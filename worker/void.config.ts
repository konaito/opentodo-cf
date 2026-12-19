import { defineConfig } from 'void/config';

export default defineConfig({
  target: 'cloudflare',
  inference: { build: 'node scripts/stage-web.mjs && node_modules/.bin/vite build' },
  cloudflare: {
    name: 'opentodo',
    account_id: '9b67e2ec0e2cf3359289e1fc860d3777',
    main: 'src/index.ts',
    compatibility_date: '2026-08-06',
    workers_dev: false,
    preview_urls: false,
    routes: [{ pattern: 'todo.konaito.com', custom_domain: true }],
    version_metadata: { binding: 'VERSION' },
    assets: {
      directory: '.void-web',
      binding: 'ASSETS',
      html_handling: 'auto-trailing-slash',
      not_found_handling: 'single-page-application',
      run_worker_first: ['/api/*', '/healthz', '/__void/*'],
    },
    d1_databases: [
      { binding: 'DB', database_name: 'opentodo-db', database_id: '22ecd809-b1f9-4aad-a970-352b8f060eb1' },
    ],
    r2_buckets: [{ binding: 'BLOBS', bucket_name: 'opentodo-blobs' }],
    migrations: [{ tag: 'v1', new_sqlite_classes: ['UserSyncDO', 'ProjectScopeDO'] }],
  },
  worker: {
    vars: {
      CF_ACCESS_TEAM_DOMAIN: 'https://fybejp.cloudflareaccess.com',
      CF_ACCESS_AUD: 'f5e2cde52fc3071ee5d9f771416cc7fa0b65a90508fb06ef12e45e249fe32e9e',
      KILL_SWITCH: '0',
      MAX_ATTACHMENT_BYTES: String(10 * 1024 * 1024),
      ATTACHMENT_QUOTA_BYTES: String(100 * 1024 * 1024),
      MAX_OPS_PER_USER: '50000',
    },
  },
});
