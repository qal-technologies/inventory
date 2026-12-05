import type { Metadata } from 'next';
import './globals.css';
import Providers from './providers';
import { siteConfig } from '@/lib/site-config';
import AccessDenied from '@/components/AccessDenied';
import PwaRegistration from '@/components/PwaRegistration';

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
  ),
  title: `${siteConfig.branding.name} - Inventory & Sales`,
  description: siteConfig.branding.description,
  creator: siteConfig.branding.developer.name,
  authors: [
    {
      name: siteConfig.branding.developer.name,
      url: siteConfig.branding.developer.url,
    },
  ],
  category: 'Business',
  appleWebApp:
    siteConfig.webApp?.enabled ?
      { capable: true, title: siteConfig.branding.name }
    : undefined,
  keywords: siteConfig.branding.keyword,
  classification: 'Business',
  icons: {
    icon: siteConfig.branding.logo,
    apple: siteConfig.branding.logo,
    shortcut: siteConfig.branding.logo,
  },
  applicationName: siteConfig.branding?.shortName || siteConfig.branding.name,
  manifest: siteConfig.webApp?.enabled ? '/manifest.webmanifest' : undefined,
  openGraph: {
    title: `${siteConfig.branding.name} - Inventory & Sales`,
    description: siteConfig.branding.description,
    type: 'website',
    images: [
      {
        url: siteConfig.branding.logo,
        width: 512,
        height: 512,
        alt: siteConfig.branding.name,
      },
    ],
  },
  twitter: {
    card: 'summary',
    title: `${siteConfig.branding.name} - Inventory & Sales`,
    description: siteConfig.branding.description,
    images: [siteConfig.branding.logo],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isAccessDenied = !siteConfig.production;
  const primary = siteConfig.branding.color?.primary || '#f472b6';
  const secondary = siteConfig.branding.color?.secondary || '#d96f87';

  return (
    <html lang='en'>
      <head>
        <link
          rel='icon'
          href={siteConfig.branding.logo}
          type='image/png'
        />
        <link
          rel='apple-touch-icon'
          href={siteConfig.branding.logo}
        />
        <meta
          name='theme-color'
          content={siteConfig.branding?.color?.theme || '#793fff'}
        />
        <meta
          name='viewport'
          content='width=device-width, initial-scale=1'
        />
      </head>
      <body
        style={
          {
            '--accent': primary,
            '--accent-hover': secondary,
            '--accent-deep': secondary,
            '--accent-glow': `color-mix(in srgb, ${primary} 35%, transparent)`,
            '--accent-light': `color-mix(in srgb, ${primary} 12%, transparent)`,
            '--pink-50': `color-mix(in srgb, ${primary} 7%, white)`,
            '--pink-100': `color-mix(in srgb, ${primary} 14%, white)`,
            '--pink-200': `color-mix(in srgb, ${primary} 28%, white)`,
            '--pink-300': primary,
            '--pink-400': primary,
            '--pink-500': secondary,
            '--pink-600': secondary,
            '--pink-700': secondary,
            '--bg-base': `color-mix(in srgb, ${primary} 5%, white)`,
            '--bg-subtle': `color-mix(in srgb, ${primary} 9%, white)`,
          } as React.CSSProperties
        }>
        {isAccessDenied ?
          <AccessDenied />
        : <Providers>
            {siteConfig.webApp?.enabled && <PwaRegistration />}
            {children}
          </Providers>
        }
      </body>
    </html>
  );
}
