'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';

interface GoogleAuthButtonProps {
  label?: string;
  mode?: 'signin' | 'signup';
  nextPath?: string | null;
  disabled?: boolean;
  onError?: (message: string) => void;
}

interface GoogleCredentialResponse {
  credential?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: GoogleCredentialResponse) => void;
            nonce?: string;
            use_fedcm_for_prompt?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              type?: 'standard' | 'icon';
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
              logo_alignment?: 'left' | 'center';
              width?: number;
              locale?: string;
            }
          ) => void;
        };
      };
    };
  }
}

const GIS_SCRIPT_ID = 'google-identity-services-script';
const GIS_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

function loadGoogleIdentityScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.google?.accounts?.id) return Promise.resolve(true);

  const existing = document.getElementById(
    GIS_SCRIPT_ID
  ) as HTMLScriptElement | null;

  if (existing) {
    return new Promise((resolve) => {
      if (window.google?.accounts?.id) {
        resolve(true);
        return;
      }
      existing.addEventListener(
        'load',
        () => resolve(Boolean(window.google?.accounts?.id)),
        { once: true }
      );
      existing.addEventListener('error', () => resolve(false), { once: true });
    });
  }

  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.id = GIS_SCRIPT_ID;
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(Boolean(window.google?.accounts?.id));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

async function generateNoncePair(): Promise<{
  rawNonce: string;
  hashedNonce: string;
}> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawNonce = btoa(String.fromCharCode(...bytes));
  const encodedNonce = new TextEncoder().encode(rawNonce);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encodedNonce);
  const hashedNonce = Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return { rawNonce, hashedNonce };
}

export function GoogleAuthButton({
  label = 'Lanjutkan dengan Google',
  mode = 'signin',
  nextPath,
  disabled = false,
  onError,
}: GoogleAuthButtonProps) {
  const router = useRouter();
  const buttonContainerRef = useRef<HTMLDivElement | null>(null);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() || '';

  const [isGisReady, setIsGisReady] = useState(false);
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const safeDestination =
    nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')
      ? nextPath
      : '/dashboard/home';

  useEffect(() => {
    if (!googleClientId) return;

    let cancelled = false;

    const setupGoogleButton = async () => {
      const loaded = await loadGoogleIdentityScript();
      if (cancelled || !loaded || !window.google?.accounts?.id) return;

      const container = buttonContainerRef.current;
      if (!container) return;

      const { rawNonce, hashedNonce } = await generateNoncePair();
      if (cancelled) return;

      window.google.accounts.id.initialize({
        client_id: googleClientId,
        nonce: hashedNonce,
        use_fedcm_for_prompt: true,
        callback: async (response: GoogleCredentialResponse) => {
          if (!response.credential) {
            onErrorRef.current?.('Gagal mendapatkan kredensial dari Google.');
            return;
          }

          setIsAuthenticating(true);
          try {
            const supabase = createClient();
            const { error } = await supabase.auth.signInWithIdToken({
              provider: 'google',
              token: response.credential,
              nonce: rawNonce,
            });

            if (error) {
              console.error('[GoogleAuthButton] signInWithIdToken error:', error.message);
              onErrorRef.current?.(
                'Gagal masuk dengan Google. Silakan coba lagi.'
              );
              setIsAuthenticating(false);
              return;
            }

            router.push(safeDestination);
            router.refresh();
          } catch {
            onErrorRef.current?.(
              'Terjadi kesalahan jaringan saat masuk dengan Google.'
            );
            setIsAuthenticating(false);
          }
        },
      });

      container.innerHTML = '';
      const width = Math.max(240, Math.min(400, Math.floor(container.offsetWidth || 384)));
      window.google.accounts.id.renderButton(container, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: mode === 'signup' ? 'signup_with' : 'continue_with',
        logo_alignment: 'center',
        width,
        locale: 'id',
      });

      if (!cancelled) {
        setIsGisReady(true);
      }
    };

    void setupGoogleButton();

    return () => {
      cancelled = true;
    };
  }, [googleClientId, mode, router, safeDestination]);

  // Fallback OAuth redirect only when NEXT_PUBLIC_GOOGLE_CLIENT_ID is not configured
  const handleFallbackOAuth = async () => {
    setIsAuthenticating(true);
    try {
      const supabase = createClient();
      const callbackUrl = new URL('/auth/callback', window.location.origin);
      if (nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')) {
        callbackUrl.searchParams.set('next', nextPath);
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: callbackUrl.toString(),
          queryParams: {
            prompt: 'select_account',
          },
        },
      });

      if (error) {
        setIsAuthenticating(false);
        onError?.(
          'Gagal memulai login dengan Google. Pastikan provider Google sudah aktif di Supabase.'
        );
      }
    } catch {
      setIsAuthenticating(false);
      onError?.('Terjadi kesalahan jaringan saat menghubungkan ke Google.');
    }
  };

  if (googleClientId) {
    return (
      <div className="relative w-full">
        {isAuthenticating && (
          <div className="w-full py-2.5 px-4 text-sm font-medium bg-slate-50 text-slate-600 border border-slate-200 rounded-xl inline-flex items-center justify-center gap-2.5">
            <Loader2 className="w-4 h-4 animate-spin text-[#1D63FF]" />
            <span>Masuk dengan Google...</span>
          </div>
        )}

        <div
          ref={buttonContainerRef}
          className={`w-full flex justify-center min-h-[44px] ${
            isAuthenticating ? 'hidden' : ''
          } ${disabled ? 'pointer-events-none opacity-60' : ''}`}
        />

        {!isGisReady && !isAuthenticating && (
          <div className="absolute inset-0 w-full py-2.5 px-4 text-sm font-medium bg-white text-slate-400 border border-slate-200 rounded-xl inline-flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Memuat tombol Google...</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleFallbackOAuth}
      disabled={disabled || isAuthenticating}
      className="w-full py-2.5 px-4 text-sm font-medium bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl shadow-xs transition disabled:opacity-60 inline-flex items-center justify-center gap-2.5 cursor-pointer"
    >
      {isAuthenticating ? (
        <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
      ) : (
        <svg
          className="w-4 h-4 shrink-0"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            fill="#4285F4"
            d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z"
          />
          <path
            fill="#FBBC05"
            d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.79.14-1.56.38-2.29v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.39l4-3.1z"
          />
          <path
            fill="#EA4335"
            d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.61l4 3.1C6.23 6.87 8.88 4.76 12 4.76z"
          />
        </svg>
      )}
      <span>{isAuthenticating ? 'Menghubungkan ke Google...' : label}</span>
    </button>
  );
}
