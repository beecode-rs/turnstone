import { constant } from '#src/util/constant'

export const backoffUtil = {
  delayMs(params: { attempt: number }): number {
    const { attempt } = params
    const safeAttempt = Math.max(attempt, 0)
    const rawDelayMs = constant.backoff.delayMs.initial * 2 ** safeAttempt
    const cap =
      safeAttempt >= constant.backoff.delayMs.prolongedAttemptThreshold
        ? constant.backoff.delayMs.prolongedMax
        : constant.backoff.delayMs.max

    return Math.min(rawDelayMs, cap)
  },
  jitterDelayMs(params: { delayMs: number; randomFraction: number }): number {
    const { delayMs, randomFraction } = params
    const jitterFactor = 1 + constant.backoff.delayMs.jitterRatio * (2 * randomFraction - 1)

    return Math.round(delayMs * jitterFactor)
  },
}
