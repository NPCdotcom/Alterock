export type SeedTaxonomyLabel = {
  key: string;
  displayName: string;
  aliases: string[];
  matchHints: string[];
};

/** Small fixed starter set (~charter 10–30). Deterministic for S1. */
export const DEFAULT_TAXONOMY_SEED: SeedTaxonomyLabel[] = [
  {
    key: "topic.general",
    displayName: "一般",
    aliases: ["general", "その他"],
    matchHints: [],
  },
  {
    key: "topic.defect",
    displayName: "不具合",
    aliases: ["bug", "障害", "defect"],
    matchHints: ["bug", "不具合", "障害", "error"],
  },
  {
    key: "area.auth",
    displayName: "認証",
    aliases: ["login", "認証", "password"],
    matchHints: ["login", "認証", "auth", "password"],
  },
  {
    key: "area.billing",
    displayName: "請求",
    aliases: ["billing", "invoice", "支払"],
    matchHints: ["請求", "billing", "invoice", "支払"],
  },
  {
    key: "area.api",
    displayName: "API",
    aliases: ["endpoint", "rest"],
    matchHints: ["api", "endpoint", "webhook"],
  },
  {
    key: "severity.p1",
    displayName: "優先度高",
    aliases: ["urgent", "至急"],
    matchHints: ["urgent", "至急", "critical"],
  },
];
