import "./index.css"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { createBrowserRouter, RouterProvider } from "react-router"

import { Layout } from "./components/Layout"
import { ApiError } from "./lib/api"
import { Catalog } from "./pages/Catalog"
import { CoursePage } from "./pages/CoursePage"
import { LessonPage } from "./pages/LessonPage"
import { NotFound } from "./pages/NotFound"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      // A 4xx answer won't change by asking again.
      retry: (n, err) => n < 2 && !(err instanceof ApiError && err.status >= 400 && err.status < 500),
    },
  },
})

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Catalog /> },
      { path: "/courses/:slug", element: <CoursePage /> },
      { path: "/courses/:slug/lessons/:position", element: <LessonPage /> },
      { path: "*", element: <NotFound /> },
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
