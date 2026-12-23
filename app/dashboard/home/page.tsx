import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getCachedUser } from '@/lib/server/auth';
import { fetchOwnerHomeSummary } from '@/lib/server/tryout-summary';
import {
  HomeCreditsFooter,
  HomeGreeting,
} from '@/components/dashboard/HomeCreditsFooter';

const STEPS = [
  {
    n: '01',
    title: 'Unggah soal',
    desc: 'Foto kertas, PDF, Word, atau teks.',
  },
  {
    n: '02',
    title: 'Disusun AI',
    desc: 'Rumus LaTeX & tipe soal otomatis rapi.',
  },
  {
    n: '03',
    title: 'Latihan / Ujian',
    desc: 'Kerjakan santai atau pakai timer.',
  },
  {
    n: '04',
    title: 'Bagikan kode',
    desc: 'Ajak hingga 10 teman lewat kode 6 digit.',
  },
];

export default async function DashboardHomePage() {
  const user = await getCachedUser();
  const { latestTryout, totalTryouts } = user
    ? await fetchOwnerHomeSummary(user.id)
    : { latestTryout: null, totalTryouts: 0 };

  const latestScore = latestTryout?.attempts[0]?.score_percentage;

  return (
    <div className="space-y-8 jk-fade-in">
      <HomeGreeting />

      {latestTryout && (
        <Link
          href={`/dashboard/my-tryout?open=${latestTryout.id}`}
          className="w-full jk-card-interactive p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-left"
        >
          <div className="space-y-1.5 min-w-0">
            <span className="jk-chip jk-chip-brand">Terakhir dibuat</span>
            <h2 className="text-[17px] font-semibold text-[var(--jk-ink)] truncate">
              {latestTryout.title}
            </h2>
            <p className="text-[13px] text-[var(--jk-muted)]">
              {latestTryout.questionCount} soal · Share {latestTryout.sharedCount}/
              {latestTryout.max_shared_users}
              {latestScore !== undefined && ` · Skor terakhir ${latestScore}%`}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--jk-brand-ink)] shrink-0">
            <span>Buka paket</span>
            <ArrowRight className="w-4 h-4" />
          </span>
        </Link>
      )}

      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-[var(--jk-ink-2)]">
            Alur singkat JadiKuis
          </h2>
          <Link
            href="/dashboard/my-tryout"
            className="text-[13px] font-medium jk-link"
          >
            Lihat semua tryout ({totalTryouts})
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {STEPS.map((item) => (
            <div key={item.n} className="jk-card p-4 space-y-2">
              <span className="jk-mono text-[11.5px] font-semibold text-[var(--jk-brand)]">
                {item.n}
              </span>
              <h3 className="text-[14.5px] font-semibold text-[var(--jk-ink)]">
                {item.title}
              </h3>
              <p className="text-[13px] text-[var(--jk-muted)] leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>

        <HomeCreditsFooter />
      </section>
    </div>
  );
}
