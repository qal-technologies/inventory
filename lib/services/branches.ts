import type { Branch } from '@/lib/firebase/converters';
import { siteConfig } from '../site-config';
import { mockBranches } from './mock-store';

/**
 * Robust fetch for branches with three layers of fallback:
 * 1. Next.js server-side API proxy (/api/branches) which uses privileged Admin SDK
 * 2. Stable static hardcoded array fallback so the application NEVER crashes or locks.
 */
export async function fetchBranches(): Promise<Branch[]> {
  if (siteConfig.useMock) {
    console.log('Using mock branches (quota optimization)');
    return mockBranches() as Branch[];
  }

  // Layer 1: Try Server-side Next.js API Route /api/branches
  try {
    const res = await fetch('/api/branches');
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list)) {
        console.log('Branches successfully fetched');
        return list;
      }
    }
  } catch (err) {
    console.error(
      'API route branches fetch failed, attempting static hardcoded fallback...',
      err,
    );
  }

  console.error(
    'Live branch fetch failed. Returning no branch data to avoid showing stale mock data.',
  );
  return [];
}

export async function fetchBranchById(id: string): Promise<Branch | null> {
  if (siteConfig.useMock)
    return mockBranches().find((branch) => branch.id === id) || null;
  try {
    const response = await fetch(`/api/branches/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    if (!response.ok) return null;
    return (await response.json()) as Branch;
  } catch {
    return null;
  }
}
