/** Client-specific options. Keep secrets in environment variables, never here. */

export type SiteConfig = {
  production?: boolean;
  useMock?: boolean;
  timeZone?: string;
  branding: {
    name: string;
    shortName?: string;
    description?: string;
    color?: {primary?: string; secondary?: string; theme?: string;};
    category?: string[];
    logo: string;
    owner?: { name: string; tel: string; email: string };
    developer: { name: string; tel: string; email: string; url: string };
    keyword?: string[] | string;
    currencySymbol?: string;
    about?: string;
    hasWorkers?: boolean;
    canRefund?: boolean;
  };
  webPush?: boolean;
  webApp?: {
    enabled: boolean;
    shortName?: string;
    startUrl?: string;
    display?: 'standalone' | 'minimal-ui' | 'fullscreen' | 'browser';
    orientation?: 'any' | 'portrait' | 'landscape';
    backgroundColor?: string;
    themeColor?: string;
    icons?: Array<{
      src: string;
      sizes: string;
      type?: string;
      purpose?: string;
    }>;
  };
  liveRefresh?: { productChangesIntervalMs?: number };
  Db2Use?: number;
  desktopMode?: boolean;
  monthlyCleanup?: {
    duration?: number;
    active?: boolean;
    outOfStock: { duration?: number; active?: boolean };
  };
  singleLogin?: boolean;
  imageUpload?: boolean;
  canCreate?: boolean;
  withProductDescription?: boolean;
  multiBranchStock?: boolean;
  allowMigration?: boolean;
  staffAside?: boolean;
  search?: { minimumLength?: number; resultLimit?: number };
  fetchLimits?: { products?: number; sales?: number; branches?: number };
};

export const siteConfig: SiteConfig = {
  production: true,
  useMock: true,
  timeZone: 'Africa/Lagos',
  branding: {
    name: 'Skincare Bestie',
    description:
      'Multi-branch inventory, sales, and profit tracking for Skincare Bestie',
    color: { primary: '#ff88c6', secondary: '#ce5672', theme: '#f472b6' },
    logo: '/images/logo.png',
    category:['Skincare', 'Business'],
    about: 'skincare',
    hasWorkers: true,
    canRefund: true,
    developer: {
      name: 'Paschal Ngaoka',
      tel: '2348132636705',
      email: 'pasqal.dev@gmail.com',
      url: 'https://wa.me/2348132636705',
    },
    keyword: ['inventory', 'sales', 'product management', 'stock management'],
    currencySymbol: '₦',
  },
  Db2Use: 2,
  canCreate: true,
  multiBranchStock: true,
  allowMigration: true,
  /* webApp: {
    enabled: false,
    shortName: 'Inventory',
    startUrl: '/',
    display: 'standalone',
    orientation: 'any',
    backgroundColor: '#ffffff',
    themeColor: '#f472b6',
    icons: [
      {
        src: '/images/logo.png',
        sizes: 'any',
        type: 'image/png',
        purpose: 'any',
      },
    ],
  },*/
  liveRefresh: { productChangesIntervalMs: 5 * 60 * 1000 },
  monthlyCleanup: {
    active: true,
    duration: 3,
    outOfStock: { active: false, duration: 1 },
  },
  search: { minimumLength: 2, resultLimit: 30 },
  fetchLimits: { products: 200, sales: 30, branches: 100 },
};

export const fetchLimit = (
  kind: 'products' | 'sales' | 'branches',
  requested?: number,
) => {
  const usesSupabase =
    !siteConfig.useMock &&
    (siteConfig.Db2Use || 1) >= 2 &&
    (kind === 'products' || kind === 'branches');
  const ceiling =
    kind === 'branches' ? 500
    : usesSupabase && kind === 'products' ? 200
    : 30;
  const configured = siteConfig.fetchLimits?.[kind] || ceiling;
  const count =
    Number.isFinite(requested) && Number(requested) > 0 ?
      Math.floor(Number(requested))
    : configured;
  return Math.max(1, Math.min(ceiling, count));
};
