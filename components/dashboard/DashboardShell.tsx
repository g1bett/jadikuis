'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  History,
  Home,
  Info,
  Loader2,
  LogOut,
  Menu,
  User,
  Users,
  X,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import type { Profile } from '@/types/examify';
import { DashboardProvider, type ToastType } from './DashboardContext';
import { Logo } from '@/components/Logo';

const TopUpModal = dynamic(
  () => import('./TopUpModal').then((mod) => mod.TopUpModal),
  { ssr: false }
);

interface DashboardShellProps {
  initialProfile: Profile;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: '/dashboard/home', label: 'Beranda', icon: Home },
  { href: '/dashboard/my-tryout', label: 'My Kuis', icon: FileText },
  { href: '/dashboard/shared', label: 'Kode Share', icon: Users },
  { href: '/dashboard/history', label: 'Riwayat', icon: History },
  { href: '/dashboard/profile', label: 'Profil', icon: User },
];

export function DashboardShell({
  initialProfile,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [profile, setProfile] = useState<Profile>(initialProfile);
  const [credits, setCredits] = useState<number>(initialProfile.credits);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isTopUpOpen, setIsTopUpOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    type: ToastType;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3800);
  }, []);

  useEffect(() => {
    setProfile(initialProfile);
    setCredits(initialProfile.credits);
  }, [initialProfile]);

  useEffect(() => {
    setAvatarLoadFailed(false);
  }, [profile.avatar_url]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const refreshCredits = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from('profiles')
      .select('credits')
      .eq('id', initialProfile.id)
      .single();

    if (data && typeof data.credits === 'number') {
      setCredits(data.credits);
    }
  }, [initialProfile.id]);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      router.push('/login');
      router.refresh();
    } finally {
      setIsLoggingOut(false);
    }
  };

  const displayName =
    profile.full_name?.trim() || profile.email.split('@')[0] || 'Pengguna';

  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'U';

  const sidebarContent = (
    <div className="flex flex-col justify-between h-full">
      <div className="p-5">
        <div className="flex items-center justify-between px-2 mb-8">
          <Link
            href="/dashboard/home"
            onClick={() => setIsMobileOpen(false)}
            aria-label="JadiKuis Beranda"
          >
            <Logo iconSize={28} textClassName="text-[17px]" />
          </Link>
          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            className="md:hidden jk-icon-btn !w-8 !h-8"
            aria-label="Tutup navigasi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={true}
                onClick={() => setIsMobileOpen(false)}
                className={`w-full flex items-center gap-3 px-3.5 h-10 rounded-xl text-[14px] transition ${
                  isActive
                    ? 'bg-[var(--jk-nav-active)] text-[var(--jk-ink)] font-semibold'
                    : 'text-[var(--jk-ink-2)] font-medium hover:bg-[var(--jk-nav-hover)] hover:text-[var(--jk-ink)]'
                }`}
              >
                <Icon
                  className={`w-[17px] h-[17px] shrink-0 ${
                    isActive
                      ? 'text-[var(--jk-brand)]'
                      : 'text-[var(--jk-muted)]'
                  }`}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="p-4 space-y-3 border-t border-[var(--jk-line)]">
        <div className="rounded-2xl border border-[var(--jk-line)] bg-[var(--jk-surface)] p-3.5 flex items-center justify-between gap-2">
          <div>
            <div className="text-[11.5px] text-[var(--jk-muted)]">
              Sisa kuota
            </div>
            <div className="jk-mono text-[16px] font-bold text-[var(--jk-ink)] leading-tight mt-0.5">
              {credits}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setIsMobileOpen(false);
              setIsTopUpOpen(true);
            }}
            className="jk-btn jk-btn-outline jk-btn-sm"
          >
            + Beli
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 px-1">
          <Link
            href="/dashboard/profile"
            onClick={() => setIsMobileOpen(false)}
            className="flex items-center gap-2.5 min-w-0 group"
          >
            {profile.avatar_url && !avatarLoadFailed ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.avatar_url}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarLoadFailed(true)}
                className="w-8 h-8 rounded-full object-cover border border-[var(--jk-line)] shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-[var(--jk-brand-soft)] text-[var(--jk-brand-ink)] border border-[var(--jk-brand-border)] flex items-center justify-center text-[11px] font-bold jk-mono shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-[var(--jk-ink)] group-hover:text-[var(--jk-brand)] transition truncate">
                {displayName}
              </div>
              <div className="text-[11.5px] text-[var(--jk-faint)] truncate">
                {profile.email}
              </div>
            </div>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="jk-icon-btn !w-8 !h-8 hover:!text-[var(--jk-red)] hover:!bg-[var(--jk-red-soft)] shrink-0"
            title="Keluar"
            aria-label="Keluar"
          >
            {isLoggingOut ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogOut className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <DashboardProvider
      value={{
        profile,
        setProfile,
        credits,
        setCredits,
        refreshCredits,
        openTopUpModal: () => setIsTopUpOpen(true),
        showToast,
      }}
    >
      <div className="min-h-screen bg-[var(--jk-paper)] text-[var(--jk-ink)] flex flex-col md:flex-row">
        {/* Mobile Top Bar */}
        <header className="md:hidden sticky top-0 z-30 h-14 px-4 bg-[var(--jk-sidebar)]/95 backdrop-blur border-b border-[var(--jk-line)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMobileOpen(true)}
              className="jk-icon-btn !w-9 !h-9"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <Link href="/dashboard/home" aria-label="JadiKuis Beranda">
              <Logo iconSize={24} textClassName="text-base" />
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setIsTopUpOpen(true)}
            className="jk-chip jk-chip-marker cursor-pointer"
          >
            {credits} kuota
          </button>
        </header>

        {/* Mobile Drawer Overlay */}
        {isMobileOpen && (
          <div
            className="md:hidden fixed inset-0 z-40 jk-backdrop"
            onClick={() => setIsMobileOpen(false)}
          >
            <aside
              className="w-64 max-w-[82vw] h-full bg-[var(--jk-sidebar)] border-r border-[var(--jk-line)] shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              {sidebarContent}
            </aside>
          </div>
        )}

        {/* Desktop Persistent Sidebar */}
        <aside className="hidden md:flex md:flex-col w-[240px] bg-[var(--jk-sidebar)] border-r border-[var(--jk-line)] shrink-0 sticky top-0 h-screen">
          {sidebarContent}
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 px-5 sm:px-9 py-7 sm:py-10 max-w-5xl w-full mx-auto">
          {children}
        </main>

        {/* Quota Top-Up Modal (lazy-loaded only when opened) */}
        {isTopUpOpen && (
          <TopUpModal
            isOpen={isTopUpOpen}
            onClose={() => setIsTopUpOpen(false)}
            onPaymentSuccess={refreshCredits}
          />
        )}

        {/* Global Dashboard Toast */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 max-w-sm bg-[var(--jk-ink)] text-white text-[13px] font-medium pl-3.5 pr-4 py-3 rounded-xl shadow-lg flex items-center gap-2.5 jk-pop-in"
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[#4ade80] shrink-0" />
            ) : toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-[#f87171] shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-[var(--jk-marker)] shrink-0" />
            )}
            <span>{toast.message}</span>
          </div>
        )}
      </div>
    </DashboardProvider>
  );
}
