import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const plusJakartaSans = localFont({
  src: "./fonts/PlusJakartaSans-Variable.woff2",
  weight: "400 800",
  style: "normal",
  display: "swap",
  variable: "--font-plus-jakarta",
});

function getSupabaseOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

function getAppUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_APP_URL || "https://jadikuis.id";
  try {
    return new URL(raw);
  } catch {
    return new URL("https://jadikuis.id");
  }
}

export const metadata: Metadata = {
  metadataBase: getAppUrl(),
  title: {
    default: "JadiKuis",
    template: "%s | JadiKuis",
  },
  description:
    "Ubah foto kertas & dokumen soal menjadi kuis dan simulasi tryout CBT interaktif berbasis AI dalam hitungan detik.",
  keywords: [
    "tryout online",
    "CBT AI",
    "latihan soal UTBK",
    "SNBT",
    "kuis AI",
    "pembahasan soal otomatis",
    "JadiKuis",
  ],
  openGraph: {
    type: "website",
    locale: "id_ID",
    siteName: "JadiKuis",
    title: "JadiKuis",
    description:
      "Unggah foto kertas soal, PDF, atau DOCX dan ubah menjadi simulasi tryout CBT lengkap dengan koreksi & pembahasan AI.",
  },
  twitter: {
    card: "summary_large_image",
    title: "JadiKuis",
    description:
      "Ubah foto & dokumen soal menjadi simulasi tryout CBT interaktif berbasis AI dalam hitungan detik.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const supabaseOrigin = getSupabaseOrigin();

  return (
    <html lang="id">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,SOFT,wght@0,9..144,75,400..600;1,9..144,75,400..600&family=JetBrains+Mono:wght@500;600;700&display=swap"
        />
        {supabaseOrigin && (
          <>
            <link
              rel="preconnect"
              href={supabaseOrigin}
              crossOrigin="anonymous"
            />
            <link rel="dns-prefetch" href={supabaseOrigin} />
          </>
        )}
      </head>
      <body
        className={`${plusJakartaSans.variable} antialiased bg-[var(--jk-paper)] text-[var(--jk-ink)]`}
      >
        {children}
      </body>
    </html>
  );
}
