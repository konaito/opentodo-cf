import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./worker/src/index.ts" with { type: "cf-worker" };

const appDomain = process.env.CLOUDFLARE_APP_DOMAIN || "todo.konaito.com";

export default defineConfig(({ isPreview }) => ({
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID || undefined,
  worker: {
    name: process.env.CLOUDFLARE_WORKER_NAME || "opentodo",
    compatibilityDate: "2026-08-06",
    entrypoint,
    workersDev: false,
    previewUrls: false,
    ...(isPreview
      ? {}
      : {
          domains: [{ hostname: appDomain, production: true, previews: false }],
        }),
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/healthz"],
    },
    exports: {
      UserSyncDO: exports.durableObject({ storage: "sqlite" }),
      ProjectScopeDO: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({
        name: process.env.CLOUDFLARE_D1_NAME || (isPreview ? "opentodo-db-preview" : "opentodo-db"),
        id: isPreview ? undefined : process.env.CLOUDFLARE_D1_ID || undefined,
      }),
      BLOBS: bindings.r2({
        name: process.env.CLOUDFLARE_R2_BUCKET || (isPreview ? "opentodo-blobs-preview" : "opentodo-blobs"),
      }),
      CF_ACCESS_TEAM_DOMAIN: bindings.text(
        process.env.CF_ACCESS_TEAM_DOMAIN || "https://fybejp.cloudflareaccess.com",
      ),
      CF_ACCESS_AUD: bindings.text(process.env.CLOUDFLARE_ACCESS_AUD || ""),
      KILL_SWITCH: bindings.text(process.env.OPENTODO_KILL_SWITCH || "0"),
      MAX_ATTACHMENT_BYTES: bindings.text(String(10 * 1024 * 1024)),
      ATTACHMENT_QUOTA_BYTES: bindings.text(String(100 * 1024 * 1024)),
      MAX_OPS_PER_USER: bindings.text("50000"),
    },
  },
}));
