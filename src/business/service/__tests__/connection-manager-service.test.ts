// Covers: ConnectionManagerService resume probe, reconnect backoff/gating and low power keepalive
// against constructor-injected fakes, a faked react-native AppState and fake timers.
// contract.yaml cannot express timers, async races or vi.mock module fakes, hence this Vitest file.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ConnectionResumeOutcomeMapper } from '#src/business/enum/connection-resume-outcome-mapper-enum'
import { HostAuthMethodMapper } from '#src/business/enum/host-auth-method-mapper-enum'
import { type SshFileStat, type SshTransport, type SshTransportParams } from '#src/business/model/ssh-transport'
import {
  ConnectionManagerService,
  type ConnectionManagerServiceParams,
  type ConnectionResumeEvent,
} from '#src/business/service/connection-manager-service'
import { backoffUtil } from '#src/util/backoff-util'
import { constant } from '#src/util/constant'

const mockAppState = vi.hoisted(() => {
  return {
    currentState: 'active',
    listeners: new Set<(state: string) => void>(),
  }
})

vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_type: string, listener: (state: string) => void) => {
      mockAppState.listeners.add(listener)

      return {
        remove: () => {
          mockAppState.listeners.delete(listener)
        },
      }
    },
    get currentState() {
      return mockAppState.currentState
    },
  },
}))

const HOST_ID = 'host-1'
const FIRST_DELAY_MS = backoffUtil.delayMs({ attempt: 0 })
const SECOND_DELAY_MS = backoffUtil.delayMs({ attempt: 1 })
const THIRD_DELAY_MS = backoffUtil.delayMs({ attempt: 2 })
const STAT: SshFileStat = { isDirectory: true, isSymbolicLink: false, modifiedAtSeconds: 0, size: 0 }

class FakeTransport {
  closeListeners: Array<() => void> = []
  isClosedSynchronously = false

  connect = vi.fn<(params: { connection: SshTransportParams }) => Promise<void>>(async () => {})
  stat = vi.fn<(params: { path: string }) => Promise<SshFileStat>>(async () => STAT)

  // the real ssh2 client reports the close asynchronously, after disconnect() has returned
  disconnect = vi.fn(() => {
    if (this.isClosedSynchronously) {
      this.close()

      return
    }
    queueMicrotask(() => {
      this.close()
    })
  })

  subscribeToClose(callback: () => void): () => void {
    this.closeListeners.push(callback)

    return () => {}
  }

  close(): void {
    this.closeListeners.forEach((listener) => {
      listener()
    })
  }
}

const createHarness = () => {
  const transports: FakeTransport[] = []
  const network = { isDown: false, isHanging: false }
  const transportFactory = vi.fn(() => {
    const transport = new FakeTransport()
    if (network.isDown) {
      transport.connect.mockRejectedValue(new Error('network down'))
    }
    if (network.isHanging) {
      transport.connect.mockReturnValue(new Promise<void>(() => {}))
    }
    transports.push(transport)

    return transport as unknown as SshTransport
  })
  const lowPowerMode = { refresh: vi.fn(async () => false) }
  const findHostConfig = vi.fn<() => object | undefined>(() => ({
    authMethod: HostAuthMethodMapper.PASSWORD,
    host: 'example.test',
    port: 22,
    username: 'user',
  }))
  const findCredentials = vi.fn<() => Promise<object | null>>(async () => ({ password: 'secret' }))
  const createVerifier = vi.fn(() => () => {})
  const takeMismatchError = vi.fn<() => Error | undefined>(() => undefined)
  const service = new ConnectionManagerService({
    credentialDal: { find: findCredentials },
    deviceKeyService: {},
    hostConfigDal: { findById: findHostConfig },
    hostKeyService: { createVerifier, takeMismatchError },
    lowPowerMode,
    transportFactory,
  } as unknown as ConnectionManagerServiceParams)
  const resumeEvents: ConnectionResumeEvent[] = []
  service.subscribeToResume((event) => {
    resumeEvents.push(event)
  })
  const transportAt = (index: number): FakeTransport => {
    const transport = transports[index]
    if (!transport) {
      throw new Error(`No transport was created at index ${index}`)
    }

    return transport
  }
  const connect = async (): Promise<FakeTransport> => {
    await service.getTransport({ hostId: HOST_ID })

    return transportAt(transports.length - 1)
  }

  return {
    connect,
    createVerifier,
    findCredentials,
    findHostConfig,
    lowPowerMode,
    network,
    resumeEvents,
    service,
    takeMismatchError,
    transportAt,
    transportFactory,
  }
}

type Harness = ReturnType<typeof createHarness>

/** Each makes one step of preparing the next attempt throw, once. */
const PREPARATION_FAILURES: Array<[string, (harness: Harness, error: Error) => void]> = [
  [
    'the host config read',
    (harness, error) => {
      harness.findHostConfig.mockImplementationOnce(() => {
        throw error
      })
    },
  ],
  [
    'the credential read',
    (harness, error) => {
      harness.findCredentials.mockRejectedValueOnce(error)
    },
  ],
  [
    'createVerifier',
    (harness, error) => {
      harness.createVerifier.mockImplementationOnce(() => {
        throw error
      })
    },
  ],
  [
    'transportFactory',
    (harness, error) => {
      harness.transportFactory.mockImplementationOnce(() => {
        throw error
      })
    },
  ],
]

/** Makes the next stats hang until the test settles them. */
const holdStat = (transport: FakeTransport) => {
  const held = { fail: (_error: Error) => {}, succeed: () => {} }
  transport.stat.mockReturnValue(
    new Promise<SshFileStat>((resolve, reject) => {
      held.fail = reject
      held.succeed = () => {
        resolve(STAT)
      }
    }),
  )

  return held
}

/** Leaves the entry reconnecting with the third backoff delay as the next one to be scheduled. */
const connectThenFailOneReconnect = async (harness: ReturnType<typeof createHarness>): Promise<void> => {
  const transport = await harness.connect()
  harness.network.isDown = true
  transport.close()
  await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS)
}

const expectNextAttemptAfter = async (
  harness: ReturnType<typeof createHarness>,
  params: { delayMs: number },
): Promise<void> => {
  const callsBefore = harness.transportFactory.mock.calls.length
  await vi.advanceTimersByTimeAsync(params.delayMs - 1)
  expect(harness.transportFactory).toHaveBeenCalledTimes(callsBefore)
  await vi.advanceTimersByTimeAsync(1)
  expect(harness.transportFactory).toHaveBeenCalledTimes(callsBefore + 1)
}

describe('ConnectionManagerService', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // 0.5 is the middle of the jitter range, so delays equal the plain backoff delays
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    mockAppState.currentState = 'active'
    mockAppState.listeners.clear()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('resume probe', () => {
    it('stats the root and reports ALIVE when the stat succeeds', async () => {
      const harness = createHarness()
      const transport = await harness.connect()

      await harness.service.handleAppActive()

      expect(transport.stat).toHaveBeenCalledWith({ path: '/' })
      expect(harness.resumeEvents).toEqual([{ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.ALIVE }])
      expect(transport.disconnect).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)
    })

    it('reports LOST and disconnects exactly once when the stat fails', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      transport.stat.mockRejectedValue(new Error('broken pipe'))

      await harness.service.handleAppActive()
      await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS)

      expect(harness.resumeEvents).toEqual([{ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.LOST }])
      expect(transport.disconnect).toHaveBeenCalledTimes(1)
    })

    it('reports LOST and disconnects exactly once when the stat exceeds the probe timeout', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      transport.stat.mockReturnValue(new Promise<SshFileStat>(() => {}))

      void harness.service.handleAppActive()
      await vi.advanceTimersByTimeAsync(constant.ssh.resumeProbeTimeoutMs - 1)
      expect(harness.resumeEvents).toEqual([])
      expect(transport.disconnect).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)

      expect(harness.resumeEvents).toEqual([{ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.LOST }])
      expect(transport.disconnect).toHaveBeenCalledTimes(1)
    })

    it('schedules the reconnect with the first backoff delay after a failed probe', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      transport.stat.mockRejectedValue(new Error('broken pipe'))

      await harness.service.handleAppActive()

      await expectNextAttemptAfter(harness, { delayMs: FIRST_DELAY_MS })
    })

    it('probes when AppState changes to active', async () => {
      const harness = createHarness()
      const transport = await harness.connect()

      mockAppState.listeners.forEach((listener) => {
        listener('active')
      })
      await vi.advanceTimersByTimeAsync(0)

      expect(transport.stat).toHaveBeenCalledTimes(1)
    })
  })

  describe('resume event of a gone entry', () => {
    it.each(['succeeds', 'fails'])(
      'is not emitted when the host is disconnected while a probe that %s is in flight',
      async (result) => {
        const harness = createHarness()
        const transport = await harness.connect()
        const held = holdStat(transport)
        const resumed = harness.service.handleAppActive()

        harness.service.disconnect({ hostId: HOST_ID })
        if (result === 'succeeds') {
          held.succeed()
        } else {
          held.fail(new Error('broken pipe'))
        }
        await resumed

        expect(harness.resumeEvents).toEqual([])
        expect(transport.disconnect).toHaveBeenCalledTimes(1)
        expect(vi.getTimerCount()).toBe(0)
      },
    )

    it('is not emitted when the entry has been replaced while the probe is in flight', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      const held = holdStat(transport)
      const resumed = harness.service.handleAppActive()
      // a reconnect that finds no host config drops the entry without a disconnect() call
      transport.close()
      harness.findHostConfig.mockReturnValueOnce(undefined)
      await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS)
      await harness.connect()

      held.succeed()
      await resumed

      expect(harness.transportFactory).toHaveBeenCalledTimes(2)
      expect(harness.resumeEvents).toEqual([])
    })
  })

  describe('overlapping probes', () => {
    it('share one stat and emit one ALIVE event', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      const held = holdStat(transport)

      const first = harness.service.handleAppActive()
      const second = harness.service.handleAppActive()
      held.succeed()
      await Promise.all([first, second])

      expect(transport.stat).toHaveBeenCalledTimes(1)
      expect(harness.resumeEvents).toEqual([{ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.ALIVE }])
    })

    it('stat again once the previous probe has settled', async () => {
      const harness = createHarness()
      const transport = await harness.connect()

      await harness.service.handleAppActive()
      await harness.service.handleAppActive()

      expect(transport.stat).toHaveBeenCalledTimes(2)
      expect(harness.resumeEvents).toHaveLength(2)
    })
  })

  describe('reconnect gate', () => {
    const dropWhileInBackground = async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      transport.close()
      mockAppState.currentState = 'background'
      await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS)

      return harness
    }

    it('does not connect when the reconnect timer fires while the app is not active', async () => {
      const harness = await dropWhileInBackground()

      await vi.advanceTimersByTimeAsync(constant.backoff.delayMs.prolongedMax * 2)

      expect(harness.transportFactory).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('reconnects a pending entry on the next handleAppActive', async () => {
      const harness = await dropWhileInBackground()
      mockAppState.currentState = 'active'

      await harness.service.handleAppActive()
      await vi.advanceTimersByTimeAsync(0)

      expect(harness.transportFactory).toHaveBeenCalledTimes(2)
    })

    it('reconnects a pending entry immediately on getTransport', async () => {
      const harness = await dropWhileInBackground()

      const transport = await harness.service.getTransport({ hostId: HOST_ID })

      expect(harness.transportFactory).toHaveBeenCalledTimes(2)
      expect(transport).toBe(harness.transportAt(1))
    })
  })

  describe('one attempt per entry', () => {
    it('ignores a stale reconnect timer callback that runs after a resume', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
      transport.close()
      const staleCallback = setTimeoutSpy.mock.calls[0]?.[0] as () => void
      harness.network.isHanging = true

      await harness.service.handleAppActive()
      await vi.advanceTimersByTimeAsync(0)
      staleCallback()
      await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS)

      expect(harness.transportFactory).toHaveBeenCalledTimes(2)
    })

    it('does not start a second attempt on a second handleAppActive', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      transport.close()
      harness.network.isHanging = true

      await harness.service.handleAppActive()
      await harness.service.handleAppActive()
      await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS)

      expect(harness.transportFactory).toHaveBeenCalledTimes(2)
    })
  })

  describe('resume reconnect', () => {
    it('reconnects an entry with an armed timer without waiting for it', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      transport.close()

      await harness.service.handleAppActive()
      await vi.advanceTimersByTimeAsync(0)

      expect(harness.transportFactory).toHaveBeenCalledTimes(2)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('keeps the attempt counter when reconnecting on resume', async () => {
      const harness = createHarness()
      await connectThenFailOneReconnect(harness)

      await harness.service.handleAppActive()
      await vi.advanceTimersByTimeAsync(0)

      expect(harness.transportFactory).toHaveBeenCalledTimes(3)
      await expectNextAttemptAfter(harness, { delayMs: THIRD_DELAY_MS })
    })
  })

  describe('reconnect delay jitter', () => {
    it.each([
      [0, FIRST_DELAY_MS * 0.8],
      [0.999, FIRST_DELAY_MS * 1.2],
    ])('scales the backoff delay by the jitter when random is %s', async (random, delayMs) => {
      vi.mocked(Math.random).mockReturnValue(random)
      const harness = createHarness()
      const transport = await harness.connect()

      transport.close()

      await expectNextAttemptAfter(harness, { delayMs })
    })
  })

  describe('attempt counter', () => {
    it('grows the delay after each failed reconnect', async () => {
      const harness = createHarness()

      await connectThenFailOneReconnect(harness)

      await expectNextAttemptAfter(harness, { delayMs: SECOND_DELAY_MS })
    })

    it('resets after a successful connect', async () => {
      const harness = createHarness()
      await connectThenFailOneReconnect(harness)
      harness.network.isDown = false
      await vi.advanceTimersByTimeAsync(SECOND_DELAY_MS)

      harness.transportAt(2).close()

      await expectNextAttemptAfter(harness, { delayMs: FIRST_DELAY_MS })
    })

    it('resets after a failed resume probe, even if disconnect reports the close synchronously', async () => {
      const harness = createHarness()
      const transport = await harness.connect()
      transport.isClosedSynchronously = true
      transport.stat.mockRejectedValue(new Error('broken pipe'))

      await harness.service.handleAppActive()

      expect(vi.getTimerCount()).toBe(1)
      await expectNextAttemptAfter(harness, { delayMs: FIRST_DELAY_MS })
    })

    it('resets after getTransport on a reconnecting entry', async () => {
      const harness = createHarness()
      await connectThenFailOneReconnect(harness)

      await expect(harness.service.getTransport({ hostId: HOST_ID })).rejects.toThrow('network down')

      await expectNextAttemptAfter(harness, { delayMs: FIRST_DELAY_MS })
    })
  })

  describe('low power keepalive', () => {
    it('passes the low power keepalive interval when low power mode is on', async () => {
      const harness = createHarness()
      harness.lowPowerMode.refresh.mockResolvedValue(true)

      const transport = await harness.connect()

      expect(transport.connect.mock.calls[0]?.[0].connection.keepaliveIntervalMs).toBe(
        constant.lowPowerMode.keepaliveIntervalMs,
      )
    })

    it('leaves the keepalive interval undefined when low power mode is off', async () => {
      const harness = createHarness()

      const transport = await harness.connect()

      expect(harness.lowPowerMode.refresh).toHaveBeenCalledTimes(1)
      expect(transport.connect.mock.calls[0]?.[0].connection.keepaliveIntervalMs).toBeUndefined()
    })
  })

  describe.each(PREPARATION_FAILURES)('when %s throws', (_step, failOnce) => {
    const startFailingAttempt = async () => {
      const harness = createHarness()
      const error = new Error('preparation failed')
      failOnce(harness, error)
      const attempt = harness.service.getTransport({ hostId: HOST_ID })
      const rejection = attempt.catch((reason: unknown) => reason)
      await vi.advanceTimersByTimeAsync(0)

      return { error, harness, rejection }
    }

    it('rejects the attempt with the original error', async () => {
      const { error, rejection } = await startFailingAttempt()

      expect(await rejection).toBe(error)
    })

    it('retries after the backoff delay and connects', async () => {
      const { harness } = await startFailingAttempt()
      const reconnected = vi.fn()
      harness.service.subscribeToReconnect(reconnected)
      expect(vi.getTimerCount()).toBe(1)

      await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS - 1)
      expect(harness.findHostConfig).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)

      expect(harness.findHostConfig).toHaveBeenCalledTimes(2)
      expect(reconnected).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('retries immediately on getTransport while waiting to reconnect', async () => {
      const { harness } = await startFailingAttempt()

      const transport = await harness.service.getTransport({ hostId: HOST_ID })

      expect(harness.findHostConfig).toHaveBeenCalledTimes(2)
      expect(transport).toBe(harness.transportAt(0))
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('failing preparation', () => {
    it('grows the delay when the next preparation fails too', async () => {
      const harness = createHarness()
      harness.findCredentials.mockRejectedValue(new Error('keychain locked'))
      void harness.service.getTransport({ hostId: HOST_ID }).catch(() => {})

      await vi.advanceTimersByTimeAsync(FIRST_DELAY_MS)
      await vi.advanceTimersByTimeAsync(SECOND_DELAY_MS - 1)
      expect(harness.findCredentials).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(1)

      expect(harness.findCredentials).toHaveBeenCalledTimes(3)
    })

    it('schedules no retry when disconnected while the credential read is in flight', async () => {
      const harness = createHarness()
      let failRead: (error: Error) => void = () => {}
      harness.findCredentials.mockReturnValueOnce(
        new Promise<object>((_resolve, reject) => {
          failRead = reject
        }),
      )
      const rejection = harness.service.getTransport({ hostId: HOST_ID }).catch((reason: unknown) => reason)

      harness.service.disconnect({ hostId: HOST_ID })
      const error = new Error('keychain locked')
      failRead(error)

      expect(await rejection).toBe(error)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('schedules no retry when disconnected before transportFactory throws', async () => {
      const harness = createHarness()
      let finishRefresh: (isLowPowerMode: boolean) => void = () => {}
      harness.lowPowerMode.refresh.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          finishRefresh = resolve
        }),
      )
      harness.transportFactory.mockImplementationOnce(() => {
        throw new Error('factory failed')
      })
      const rejection = harness.service.getTransport({ hostId: HOST_ID }).catch((reason: unknown) => reason)
      await vi.advanceTimersByTimeAsync(0)

      harness.service.disconnect({ hostId: HOST_ID })
      finishRefresh(false)
      await rejection

      expect(harness.transportFactory).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  describe('giving up', () => {
    it.each<[string, (harness: Harness) => void, string]>([
      [
        'there is no host config',
        (harness) => {
          harness.findHostConfig.mockReturnValueOnce(undefined)
        },
        'No host config found',
      ],
      [
        'there is no stored credential',
        (harness) => {
          harness.findCredentials.mockResolvedValueOnce(null)
        },
        'No stored credential',
      ],
      [
        'the host key does not match',
        (harness) => {
          harness.network.isDown = true
          harness.takeMismatchError.mockReturnValueOnce(new Error('host key mismatch'))
        },
        'host key mismatch',
      ],
    ])('drops the entry without a retry when %s', async (_reason, arrange, message) => {
      const harness = createHarness()
      arrange(harness)

      await expect(harness.service.getTransport({ hostId: HOST_ID })).rejects.toThrow(message)

      expect(vi.getTimerCount()).toBe(0)
      harness.network.isDown = false
      await expect(harness.service.getTransport({ hostId: HOST_ID })).resolves.toBeDefined()
    })
  })
})
