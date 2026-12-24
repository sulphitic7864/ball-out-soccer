import type { LeagueDatabase } from '../types.ts';

export function SponsorsPage({ db }: { db: LeagueDatabase }) {
  const approvedPartners = db.partners.filter((partner) => partner.status === 'Approved');

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 px-4 py-10 sm:px-6">
      <header className="space-y-3">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-400">
          Ball Out Soccer
        </p>
        <h1 className="font-display text-3xl font-bold text-white sm:text-4xl">
          Sponsors &amp; Partners
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-300">
          Meet the local businesses and organizations supporting our leagues and players.
        </p>
      </header>

      {approvedPartners.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-[#111821] p-6 text-sm text-slate-400">
          Sponsor and partner listings will appear here soon.
        </p>
      ) : (
        <section aria-label="Approved sponsors and partners" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {approvedPartners.map((partner) => (
            <article
              key={partner.id}
              className="space-y-3 rounded-xl border border-white/10 bg-[#111821] p-5"
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-emerald-400">
                {partner.category}
              </p>
              <h2 className="text-lg font-bold text-white">{partner.name}</h2>
              <p className="text-sm leading-relaxed text-slate-300">{partner.tagline}</p>
              <a
                href={partner.promoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-white hover:bg-white/5"
              >
                Visit partner
              </a>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}