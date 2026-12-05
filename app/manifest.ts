import type { MetadataRoute } from 'next';
import { siteConfig } from '@/lib/site-config';

/** Manifest metadata follows the selected brand configuration at build time. */
export default function manifest(): MetadataRoute.Manifest {
  const config = siteConfig?.webApp;
  const icons: any =
    config?.icons?.length ?
      config.icons
    : [
        {
          src: siteConfig.branding.logo,
          sizes: 'any',
          type: 'image/png',
          purpose: 'any',
        },
      ];

  return {
    id: '/',
    name: siteConfig.branding.name,
    short_name: config?.shortName || siteConfig.branding.name.slice(0, 12),
    description:
      siteConfig.branding.description ||
      `${siteConfig.branding.name} inventory and sales`,
    start_url: config?.startUrl || '/',
    scope: '/',
    display: config?.display || 'standalone',
    orientation: config?.orientation || 'any',
    background_color: config?.backgroundColor || '#ffffff',
    theme_color:
      config?.themeColor || siteConfig.branding.color?.theme || '#f472b6',
    icons,
  };
}
