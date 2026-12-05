import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { siteConfig } from '@/lib/site-config';

export function proxy(request: NextRequest) {
  // In mock mode the UI uses tab-scoped sessionStorage adapters. Fail closed
  // on API calls so a forgotten mock branch cannot consume a live quota.
  if (siteConfig.useMock && request.nextUrl.pathname.startsWith('/api')) {
    return NextResponse.json(
      { error: 'API routes are disabled while mock mode is enabled.' },
      { status: 503 },
    );
  }
  if (!siteConfig.production) {
    if (request.nextUrl.pathname.startsWith('/api')) {
      return NextResponse.json(
        {
          error:
            'Service Unavailable: Website is currently offline or undergoing maintenance.',
        },
        { status: 503 },
      );
    }
  }

  if (
    request.nextUrl.pathname.startsWith('/admin/create') &&
    !siteConfig.canCreate
  ) {
    return NextResponse.json(
      {
        error:
          'Service Unavailable: Website is currently offline or undergoing maintenance.',
      },
      { status: 503 },
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: '/api/:path*',
};
