'use client';
import { useQuery } from '@tanstack/react-query';
import { fetchBranches } from '@/lib/services/branches';

export function useBranches(enabled = true) {
  return useQuery({
    queryKey: ['branches'],
    queryFn: fetchBranches,
    enabled,
    staleTime: 3600_000, // Branches rarely change, cache for 1 hour
  });
}

// Make a hook that fetches for only one branch too, so it doesnt need to scan or import all data from every branches for just a single data check or manipulation.
