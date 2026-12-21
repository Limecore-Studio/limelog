// Stands in for `iceberg-js` (vite.config.ts). supabase's storage client
// imports it for analytics buckets, which LimeLog does not have, and it was
// 5 KiB of every cold start.
export class IcebergRestCatalog {
  constructor() {
    throw new Error('Analytics buckets are not part of LimeLog');
  }
}
