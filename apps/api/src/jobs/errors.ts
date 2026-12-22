/** A build failure whose message is meant for the admin (shown in the dashboard as-is). */
export class BuildError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BuildError"
  }
}

/** The job queue (Redis) can't be reached. */
export class QueueUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("The job queue (Redis) is unavailable.", { cause })
    this.name = "QueueUnavailableError"
  }
}
