/** Where to go after signing in. Only pages of this site: a link must not be able to send someone elsewhere. */
export function safeNext(next: string | null): string {
  if (!next || !/^\/(?![/\\])/.test(next) || /[\\\u0000-\u001f]/.test(next)) return "/"
  return /^\/(signin|signup|forgot-password|reset-password|confirm-email)(?=$|[/?#])/.test(next) ? "/" : next
}

export const withNext = (page: "/signin" | "/signup", next: string) => {
  const to = safeNext(next)
  return to === "/" ? page : `${page}?next=${encodeURIComponent(to)}`
}
