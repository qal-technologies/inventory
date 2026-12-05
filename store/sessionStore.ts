'use client';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  startOfMonth,
  endOfMonth,
  format,
  parse,
  isAfter,
  isBefore,
} from 'date-fns';
import type { accessType } from '@/app/admin/create/page';
import type {SessionPayload} from '@/lib/auth/session';
import type {AWorker} from '@/lib/firebase/converters';

interface SessionState {
  user: SessionPayload | null;
  branchId: string | null;
  branchName: string | null;
  month: string | null;
  worker?: AWorker;

  setMonth: (month: string | null) => void;
  setUser: (user: SessionPayload | null) => void;
  setBranch: (branchId: string | null, branchName: string | null, Worker?: AWorker | null) => void;
  clearSession: () => void;

  _hasHydrated: boolean;
  setHasHydrated: (state: boolean) => void;

  // Month filter helpers
  getMonthRange: () => { start: Date; end: Date } | null;
  isDateInSelectedMonth: (date: string | Date) => boolean;
  getAvailableMonths: () => string[];
}

export const useSessionStore = create<SessionState>()(
  persist(
    (set, get) => ({
      user: null,
      branchId: null,
      branchName: null,
      month: null,
      worker: undefined,

      setMonth: (month) => set({ month: month || null }),
      setUser: (user) => set((state) => ({
        user,
        ...(state.user?.uid !== user?.uid || state.user?.branchId !== user?.branchId ? { branchId:null, branchName:null } : {}),
      })),
      setBranch: (branchId, branchName, worker) =>
        set({
          branchId: branchId || null,
          branchName: branchName || null,
          worker: worker || undefined
        }),

      clearSession: () =>
        set({
          user: null,
          branchId: null,
          branchName: null,
          month: null,
          worker: undefined,
        }),

      _hasHydrated: false,
      setHasHydrated: (state) => set({ _hasHydrated: state }),

      /**
       * Get start and end dates for selected month
       */
      getMonthRange: () => {
        const { month } = get();
        if (!month) return null;

        try {
          const date = parse(month, 'yyyy-MM', new Date());
          return {
            start: startOfMonth(date),
            end: endOfMonth(date),
          };
        } catch {
          console.error('Invalid month format:', month);
          return null;
        }
      },

      /**
       * Check if a date falls within selected month
       */
      isDateInSelectedMonth: (date: string | Date) => {
        const { month } = get();
        if (!month) return true; // If no month selected, include all

        const range = get().getMonthRange();
        if (!range) return false;

        const dateObj = typeof date === 'string' ? new Date(date) : date;
        return (
          (isAfter(dateObj, range.start) ||
            dateObj.getTime() === range.start.getTime()) &&
          (isBefore(dateObj, range.end) ||
            dateObj.getTime() === range.end.getTime())
        );
      },

      /**
       * Get list of available months for filtering (last 12 months)
       */
      getAvailableMonths: () => {
        const months: string[] = [];
        const now = new Date();

        for (let i = 0; i < 12; i++) {
          const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
          months.push(format(date, 'yyyy-MM'));
        }

        return months;
      },
    }),
    {
      name: 'inv-session-v2', // Changed name to avoid conflicts with old schema if any
      storage: createJSONStorage(() => sessionStorage),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);
