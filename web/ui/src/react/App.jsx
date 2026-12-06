export default function App() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-6 py-8 sm:px-10">
        <header className="flex items-center justify-between border-b border-neutral-800 pb-5">
          <a className="text-sm font-semibold tracking-wide" href="#overview">
            OASIS <span className="text-lime-300">/</span> NETGUARD
          </a>
          <span className="font-mono text-xs text-neutral-500">REACT PREVIEW</span>
        </header>

        <div className="grid flex-1 items-center gap-12 py-16 lg:grid-cols-[1.4fr_0.6fr]">
          <section id="overview">
            <p className="mb-5 font-mono text-xs uppercase tracking-[0.18em] text-lime-300">
              Frontend migration / stage 01
            </p>
            <h1 className="max-w-3xl text-4xl font-semibold leading-tight sm:text-6xl">
              A new frontend foundation, without disrupting the desktop app.
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-neutral-400">
              React, Vite, Tailwind CSS, and shadcn/ui are wired into a separate
              preview build. The existing WebView2 interface remains the production
              version while screens are migrated.
            </p>
          </section>

          <aside className="border-l border-neutral-800 pl-6">
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-neutral-500">
              Migration checkpoint
            </p>
            <dl className="mt-6 divide-y divide-neutral-800 text-sm">
              <div className="flex justify-between gap-6 py-3">
                <dt className="text-neutral-400">React entry</dt>
                <dd className="text-lime-300">Ready</dd>
              </div>
              <div className="flex justify-between gap-6 py-3">
                <dt className="text-neutral-400">Local asset paths</dt>
                <dd className="text-lime-300">Configured</dd>
              </div>
              <div className="flex justify-between gap-6 py-3">
                <dt className="text-neutral-400">Native bridge</dt>
                <dd className="text-neutral-500">Next stage</dd>
              </div>
            </dl>
          </aside>
        </div>

        <footer className="border-t border-neutral-800 pt-4 font-mono text-xs text-neutral-600">
          Staging build only · the shipped Preact interface is unchanged
        </footer>
      </div>
    </main>
  );
}