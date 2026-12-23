/** Where the generator reports problems it worked around. A pino logger fits as it is. */
export interface GeneratorLogger {
  debug(details: object, message: string): void
  warn(details: object, message: string): void
}
