'use client';

import React, { createContext, useContext } from 'react';
import type { Profile } from '@/types/tryout';

export type ToastType = 'info' | 'success' | 'error';

interface DashboardContextValue {
  profile: Profile;
  setProfile: React.Dispatch<React.SetStateAction<Profile>>;
  credits: number;
  setCredits: React.Dispatch<React.SetStateAction<number>>;
  refreshCredits: () => Promise<void>;
  openTopUpModal: () => void;
  showToast: (message: string, type?: ToastType) => void;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

export function DashboardProvider({
  value,
  children,
}: {
  value: DashboardContextValue;
  children: React.ReactNode;
}) {
  return (
    <DashboardContext.Provider value={value}>
      {children}
    </DashboardContext.Provider>
  );
}

export function useDashboard() {
  const ctx = useContext(DashboardContext);
  if (!ctx) {
    throw new Error('useDashboard must be used within a DashboardProvider');
  }
  return ctx;
}
