import { NavLink, Outlet, useNavigate } from "react-router"

import { auth } from "../lib/auth"
import { cx } from "./ui"

const NAV = [
  { to: "/", label: "Overview", end: true },
  { to: "/courses", label: "Courses", end: false },
  { to: "/new", label: "New course", end: false },
]

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="7" fill="#1F1A2E" />
      <rect x="5" y="13" width="7" height="6" rx="1.5" fill="#5B3FD9" />
      <rect x="13.5" y="13" width="5" height="6" rx="1.5" fill="#9C8CF0" />
      <rect x="20" y="13" width="7" height="6" rx="1.5" fill="#5B3FD9" />
    </svg>
  )
}

export function Layout() {
  const navigate = useNavigate()
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="flex flex-col border-b border-line bg-surface md:sticky md:top-0 md:h-dvh md:border-r md:border-b-0">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 md:block md:py-7">
          <div className="flex items-center gap-3">
            <Mark />
            <div className="leading-tight">
              <p className="font-display text-lg font-bold">Course Studio</p>
              <p className="text-[13px] text-muted">Tutorials into courses</p>
            </div>
          </div>
          <nav className="flex gap-1 md:mt-9 md:flex-col" aria-label="Main">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  cx("rounded-lg px-3 py-2 text-[15px] font-bold transition-colors", isActive ? "bg-accent-wash text-accent-strong" : "text-muted hover:text-ink")
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="px-5 pb-4 md:mt-auto md:pb-6">
          <button
            className="text-sm text-muted hover:text-ink"
            onClick={() => {
              auth.signOut()
              navigate("/login")
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="mx-auto w-full min-w-0 max-w-6xl px-5 py-8 sm:px-8 md:py-12">
        <Outlet />
      </main>
    </div>
  )
}
