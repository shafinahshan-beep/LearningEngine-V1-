import { Link, Outlet, ScrollRestoration, useLocation } from "react-router"

import { useStudent } from "../lib/account"
import { withNext } from "../lib/next"
import { notify, useNotice } from "../lib/notice"

export function Layout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2">Skip to content</a>
      <header className="print:hidden on-stage bg-ink text-white">
        <div className="page flex h-16 items-center justify-between">
          <Link to="/" className="font-display flex items-center gap-3 text-lg font-bold">
            <span className="flex gap-0.5" aria-hidden>
              <span className="h-4 w-4 rounded-[3px] bg-marker" />
              <span className="h-4 w-2.5 rounded-[3px] bg-marker" />
              <span className="h-4 w-4 rounded-[3px] bg-accent-soft" />
            </span>
            Learning Engine
          </Link>
          <nav aria-label="Main" className="flex min-w-0 items-center gap-6 pl-4 font-bold">
            <Link to="/" className="hidden text-white/80 hover:text-white sm:block">All courses</Link>
            <AccountLink />
          </nav>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        <Outlet />
      </main>
      <Notice />
      <ScrollRestoration getKey={(l) => (l.pathname === "/" ? "/" : l.key)} />
    </div>
  )
}

/** Nothing until it's known who is here, so "Sign in" never flashes at someone who already is. */
function AccountLink() {
  const student = useStudent()
  const { pathname, search } = useLocation()
  if (student === undefined) return null
  return student ? (
    <Link to="/account" className="max-w-40 truncate text-white/80 hover:text-white" aria-label={`Your account, ${student.name}`}>{student.name}</Link>
  ) : (
    <Link to={withNext("/signin", pathname + search)} className="shrink-0 text-white/80 hover:text-white">Sign in</Link>
  )
}

function Notice() {
  const text = useNotice()
  return (
    <div role="alert" className="print:hidden on-stage fixed inset-x-4 bottom-4 z-40 mx-auto max-w-lg">
      {text && (
        <div className="flex items-center justify-between gap-4 rounded-xl bg-ink px-5 py-3.5 text-white ring-1 ring-white/20">
          <p>{text}</p>
          <button type="button" className="shrink-0 font-bold text-marker" onClick={() => notify("")}>Dismiss</button>
        </div>
      )}
    </div>
  )
}
