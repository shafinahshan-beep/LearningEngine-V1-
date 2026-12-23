import "./index.css"

import { QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { createBrowserRouter, RouterProvider } from "react-router"

import { Layout } from "./components/Layout"
import { queryClient } from "./lib/account"
import { Account } from "./pages/Account"
import { Catalog } from "./pages/Catalog"
import { CertificatePage } from "./pages/CertificatePage"
import { CoursePage } from "./pages/CoursePage"
import { LessonPage } from "./pages/LessonPage"
import { ConfirmEmail, ForgotPassword, ResetPassword } from "./pages/EmailLinks"
import { NotFound } from "./pages/NotFound"
import { SignIn } from "./pages/SignIn"

const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: "/", element: <Catalog /> },
      { path: "/courses/:slug", element: <CoursePage /> },
      { path: "/courses/:slug/lessons/:position", element: <LessonPage /> },
      { path: "/certificates/:code", element: <CertificatePage /> },
      { path: "/signin", element: <SignIn key="in" /> },
      { path: "/signup", element: <SignIn key="up" isNew /> },
      { path: "/forgot-password", element: <ForgotPassword /> },
      { path: "/reset-password", element: <ResetPassword /> },
      { path: "/confirm-email", element: <ConfirmEmail /> },
      { path: "/account", element: <Account /> },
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
