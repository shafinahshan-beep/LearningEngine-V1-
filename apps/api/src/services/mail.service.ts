import nodemailer from "nodemailer"

import { env, isProd } from "../config/env.js"
import { logger } from "../utils/logger.js"

export type Mail = { to: string; subject: string; lines: string[]; link?: { label: string; url: string } }

/** In production mail needs an SMTP server. In development, without one, messages are written to the log instead. */
export const mailEnabled = () => Boolean(env.SMTP_HOST) || !isProd

const transport = env.SMTP_HOST
  ? nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      // Never send the password over an unencrypted connection.
      requireTLS: Boolean(env.SMTP_USER) && env.SMTP_PORT !== 465,
      ...(env.SMTP_USER && { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } }),
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    })
  : null

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

function render({ lines, link }: Mail) {
  const text = [lines[0], ...(link ? [link.url] : []), ...lines.slice(1)].join("\n\n")
  const p = (s: string) => `<p style="margin:0 0 16px">${escape(s)}</p>`
  const button = link
    ? `<p style="margin:0 0 16px"><a href="${escape(link.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#5b3fd9;color:#ffffff;font-weight:bold;text-decoration:none">${escape(link.label)}</a></p>`
    : ""
  const html = `<div style="font:16px/1.5 sans-serif;color:#1f1a2e;max-width:480px">${p(lines[0]!)}${button}${lines.slice(1).map(p).join("")}</div>`
  return { text, html }
}

/** Kept in an object so tests can replace it. */
export const mailer = {
  async send(mail: Mail) {
    const { text, html } = render(mail)
    if (!transport) {
      logger.info(`Email to ${mail.to} (not sent, SMTP_HOST is empty)\n${mail.subject}\n\n${text}`)
      return
    }
    await transport.sendMail({ from: env.MAIL_FROM, to: mail.to, subject: mail.subject, text, html })
  },
}

const sending = new Set<Promise<void>>()

/**
 * Runs without making the request wait. That keeps a slow mail server from slowing the site, and keeps the
 * response time from telling whether an account exists. The address and the link stay out of the log.
 */
export function inBackground(subject: string, work: () => Promise<void>) {
  const job = work()
    .catch((err: Error) => logger.error({ err: { message: err.message, code: (err as { code?: string }).code }, subject }, "Email not sent"))
    .finally(() => sending.delete(job))
  sending.add(job)
}

export const sendInBackground = (mail: Mail) => inBackground(mail.subject, () => mailer.send(mail))

/** Resolves when nothing is being sent any more. Used when shutting down. */
export async function mailSettled() {
  while (sending.size) await Promise.all(sending)
}
