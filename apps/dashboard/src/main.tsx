import "./index.css"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from "react-router"

import { Layout } from "./components/Layout"
import { useSignedIn } from "./lib/auth"
import { Build } from "./pages/Build"
import { CourseEditor } from "./pages/CourseEditor"
import { Courses } from "./pages/Courses"
import { Login } from "./pages/Login"
import { NewCourse } from "./pages/NewCourse"
import { Overview } from "./pages/Overview"

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, err) => n < 2 && !("status" in err && Number(err.status) >= 400 && Number(err.status) < 500), staleTime: 5_000 } },
})

function RequireAuth({ children }: { children: ReactNode }) {
  const signedIn = useSignedIn()
  const location = useLocation()
  return signedIn ? children : <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
}

const router = createBrowserRouter([
  { path: "/login", element: <Login /> },
  {
    element: (
      <RequireAuth>
        <Layout />
      </RequireAuth>
    ),
    children: [
      { path: "/", element: <Overview /> },
      { path: "/courses", element: <Courses /> },
      { path: "/new", element: <NewCourse /> },
      { path: "/courses/:id", element: <CourseEditor /> },
      { path: "/courses/:id/build", element: <Build /> },
      { path: "*", element: <Navigate to="/" replace /> },
    ],
  },
])

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
)
