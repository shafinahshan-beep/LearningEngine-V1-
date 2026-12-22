import { Link, Outlet, ScrollRestoration } from "react-router"

export function Layout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
      <header className="on-stage bg-ink text-white">
        <div className="page flex h-16 items-center justify-between">
          <Link to="/" className="font-display flex items-center gap-3 text-lg font-bold">
            <span className="flex gap-0.5" aria-hidden>
              <span className="h-4 w-4 rounded-[3px] bg-marker" />
              <span className="h-4 w-2.5 rounded-[3px] bg-marker" />
              <span className="h-4 w-4 rounded-[3px] bg-accent-soft" />
            </span>
            Learning Engine
          </Link>
          <Link to="/" className="font-bold text-white/80 hover:text-white">All courses</Link>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Outlet />
      </main>
      <ScrollRestoration getKey={(l) => (l.pathname === "/" ? "/" : l.key)} />
    </div>
  )
}
