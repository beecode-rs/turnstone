// Covers: ChangeWatcherService polling and inotify lifecycle (focus gating, app state, resume,
// low power, transport close and swap) against constructor-injected fakes, a fake SshTransport
// and a faked react-native AppState.
// contract.yaml cannot express timers or async races, so this is a Vitest file.

import { Buffer } from 'buffer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ConnectionResumeOutcomeMapper } from '#src/business/enum/connection-resume-outcome-mapper-enum'
import {
  type SshDirEntry,
  type SshExecHandle,
  type SshExecResult,
  type SshFileChunk,
  type SshFileStat,
  type SshTransport,
} from '#src/business/model/ssh-transport'
import { type TreeEntry } from '#src/business/model/tree-entry'
import { type CapabilityProbeService } from '#src/business/service/capability-probe-service'
import { ChangeWatcherService } from '#src/business/service/change-watcher-service'
import { type TreeService } from '#src/business/service/tree-service'

const mockAppState = vi.hoisted(() => {
  return { listener: null } as { listener: ((status: string) => void) | null }
})

vi.mock('react-native', () => ({
  AppState: {
    addEventListener: (_type: string, listener: (status: string) => void) => {
      mockAppState.listener = listener

      return { remove: () => undefined }
    },
  },
}))

const HOST_ID = 'host-1'
const DIR_A = '/srv/a'
const DIR_B = '/srv/b'
const FILE_A = '/srv/a/notes.md'
const FILE_B = '/srv/b/todo.md'
const LONG_ENOUGH_MS = 600000

type FakeExec = {
  cancel: ReturnType<typeof vi.fn<() => void>>
  close: () => void
  command: string
  emit: (text: string) => void
}

class FakeTransport implements SshTransport {
  closeCallbacks = new Set<() => void>()
  execCallCount = 0
  execs: FakeExec[] = []
  isExecFailing = false
  statPaths: string[] = []
  stats = new Map<string, { modifiedAtSeconds: number; size: number }>()

  async stat(params: { path: string }): Promise<SshFileStat> {
    this.statPaths.push(params.path)
    const stat = this.stats.get(params.path) ?? { modifiedAtSeconds: 1, size: 1 }

    return { isDirectory: false, isSymbolicLink: false, ...stat }
  }

  exec(params: { command: string; onStdoutChunk: (chunk: Buffer) => void }): SshExecHandle {
    this.execCallCount += 1
    if (this.isExecFailing) {
      throw new Error('not connected')
    }
    let close = (): void => undefined
    const result = new Promise<SshExecResult>((resolve) => {
      close = () => {
        resolve({ exitCode: 1, isCancelled: false, signal: null })
      }
    })
    const cancel = vi.fn<() => void>()
    this.execs.push({
      cancel,
      close: () => {
        close()
      },
      command: params.command,
      emit: (text) => {
        params.onStdoutChunk(Buffer.from(text))
      },
    })

    return { cancel, result }
  }

  subscribeToClose(callback: () => void): () => void {
    this.closeCallbacks.add(callback)

    return () => {
      this.closeCallbacks.delete(callback)
    }
  }

  emitClose(): void {
    this.closeCallbacks.forEach((callback) => {
      callback()
    })
  }

  countStats(path: string): number {
    return this.statPaths.filter((statPath) => statPath === path).length
  }

  async connect(): Promise<void> {
    return undefined
  }

  disconnect(): void {
    return undefined
  }

  async readDir(): Promise<SshDirEntry[]> {
    return []
  }

  async lstat(params: { path: string }): Promise<SshFileStat> {
    return this.stat(params)
  }

  async readRange(): Promise<SshFileChunk> {
    return { bytes: Buffer.alloc(0), bytesRead: 0 }
  }
}

const flush = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0)
}

const advance = async (ms: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(ms)
}

const emitAppState = (status: 'active' | 'background'): void => {
  mockAppState.listener?.(status)
}

const createEntry = (params: { name: string; size: number }): TreeEntry => {
  return { isDir: false, mtime: 1, name: params.name, size: params.size }
}

const createHarness = (options: { isInotifyAvailable?: boolean; isLowPowerModeEnabled?: boolean } = {}) => {
  const { isInotifyAvailable = false, isLowPowerModeEnabled = false } = options
  const transport = new FakeTransport()
  const listDirectory = vi.fn<(params: { path: string }) => Promise<TreeEntry[]>>(async () => [])
  const service = new ChangeWatcherService({
    capabilityProbe: { probe: async () => ({ isInotifyAvailable }) } as unknown as CapabilityProbeService,
    isLowPowerModeEnabled: () => isLowPowerModeEnabled,
    treeService: { listDirectory } as unknown as TreeService,
  })
  const focus = { isDirectoryFocused: true, isFileAFocused: true, isFileBFocused: true }
  const paths = [DIR_A, DIR_B]
  const onReconcile = vi.fn()
  const onFileChange = vi.fn()

  const watchDirectories = async (): Promise<void> => {
    service.watchDirectories({
      getPaths: () => [...paths],
      hostId: HOST_ID,
      isFocused: () => focus.isDirectoryFocused,
      onReconcile,
      transport,
    })
    await flush()
  }

  const watchDirectoriesWithLiveInotify = async (): Promise<void> => {
    await watchDirectories()
    transport.statPaths = []
  }

  const watchFile = async (path: string = FILE_A): Promise<void> => {
    service.watchFile({
      hostId: HOST_ID,
      isFocused: () => (path === FILE_A ? focus.isFileAFocused : focus.isFileBFocused),
      onChange: onFileChange,
      path,
      transport,
    })
    await flush()
  }

  return {
    focus,
    listDirectory,
    onFileChange,
    onReconcile,
    paths,
    service,
    transport,
    watchDirectories,
    watchDirectoriesWithLiveInotify,
    watchFile,
  }
}

describe('ChangeWatcherService', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    mockAppState.listener = null
  })

  describe('directory poll gating', () => {
    it('stats every watched path on each tick while focused', async () => {
      const harness = createHarness()
      await harness.watchDirectories()

      await advance(20000)

      expect(harness.transport.countStats(DIR_A)).toBe(2)
      expect(harness.transport.countStats(DIR_B)).toBe(2)
    })

    it('stops polling once a tick finds the directory view unfocused', async () => {
      const harness = createHarness()
      await harness.watchDirectories()
      harness.focus.isDirectoryFocused = false

      await advance(LONG_ENOUGH_MS)

      expect(harness.transport.statPaths).toEqual([DIR_A, DIR_B])
      expect(vi.getTimerCount()).toBe(0)
    })

    it('polls at once and resumes scheduling when the directory view regains focus', async () => {
      const harness = createHarness()
      await harness.watchDirectories()
      harness.focus.isDirectoryFocused = false
      await advance(LONG_ENOUGH_MS)
      harness.focus.isDirectoryFocused = true

      harness.service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: true })
      await flush()

      expect(harness.transport.countStats(DIR_A)).toBe(2)

      await advance(20000)

      expect(harness.transport.countStats(DIR_A)).toBe(3)
    })
  })

  describe('directory blur', () => {
    it('clears the directory timer and cancels the inotify exec at once', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()

      harness.service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: false })

      expect(harness.transport.execs[0].cancel).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('drops a pending inotify dirty refresh', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      harness.transport.execs[0].emit(`CREATE\t${DIR_A}/new.md\n`)

      harness.service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: false })
      await advance(LONG_ENOUGH_MS)

      expect(harness.transport.statPaths).toEqual([])
    })

    it('leaves file watches polling on their tick', async () => {
      const harness = createHarness()
      await harness.watchDirectories()
      await harness.watchFile()

      harness.service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: false })
      await advance(5000)

      expect(harness.transport.countStats(FILE_A)).toBe(2)
      expect(harness.transport.countStats(DIR_A)).toBe(1)
    })
  })

  describe('directory poll interval with inotify', () => {
    it('re-arms the already scheduled round to 120 s once inotify starts', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()

      await advance(119999)

      expect(harness.transport.statPaths).toEqual([])

      await advance(1)

      expect(harness.transport.statPaths).toEqual([DIR_A, DIR_B])
    })

    it('polls every 20 s when inotify is not available', async () => {
      const harness = createHarness()
      await harness.watchDirectories()

      await advance(40000)

      expect(harness.transport.countStats(DIR_A)).toBe(3)
      expect(harness.transport.execs).toHaveLength(0)
    })

    it('re-arms the scheduled round to 20 s when the exec dies', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      // Four earlier deaths push the next retry delay past the 20 s fallback interval.
      for (const retryDelayMs of [2000, 4000, 8000, 16000]) {
        harness.transport.execs.at(-1)?.close()
        await advance(retryDelayMs)
      }
      harness.transport.statPaths = []
      harness.transport.execs.at(-1)?.close()

      await advance(19999)

      expect(harness.transport.statPaths).toEqual([])

      await advance(1)

      expect(harness.transport.statPaths).toEqual([DIR_A, DIR_B])
    })

    it('restarts the inotify exec after the retry delay', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      harness.transport.execs[0].close()

      await advance(2000)

      expect(harness.transport.execs).toHaveLength(2)
    })
  })

  describe('directory path set changes', () => {
    it('restarts inotify with the new paths and polls only the new one', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      harness.paths.push('/srv/c')

      harness.service.notifyDirectoryPathsChanged({ hostId: HOST_ID })
      await flush()

      expect(harness.transport.execs[0].cancel).toHaveBeenCalledTimes(1)
      expect(harness.transport.execs[1].command).toBe(
        harness.service.buildInotifyCommand({ paths: [DIR_A, DIR_B, '/srv/c'] }),
      )
      expect(harness.transport.statPaths).toEqual(['/srv/c'])
    })
  })

  describe('app backgrounding', () => {
    it('clears every timer and cancels the inotify exec', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await harness.watchFile()
      harness.transport.execs[0].emit(`CREATE\t${DIR_A}/new.md\n`)

      emitAppState('background')

      expect(harness.transport.execs[0].cancel).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('polls nothing and keeps inotify down even when notified', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await harness.watchFile()
      emitAppState('background')
      harness.transport.statPaths = []
      harness.paths.push('/srv/c')

      harness.service.notifyDirectoryPathsChanged({ hostId: HOST_ID })
      harness.service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: true })
      harness.service.notifyFileFocus({ hostId: HOST_ID })
      await advance(LONG_ENOUGH_MS)

      expect(harness.transport.statPaths).toEqual([])
      expect(harness.transport.execs).toHaveLength(1)
    })
  })

  describe('resume', () => {
    const createBackgroundedHarness = async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await harness.watchFile()
      emitAppState('background')
      harness.transport.statPaths = []

      return harness
    }

    it('runs nothing on active until the resume outcome arrives', async () => {
      const harness = await createBackgroundedHarness()

      emitAppState('active')
      await advance(LONG_ENOUGH_MS)

      expect(harness.transport.statPaths).toEqual([])
      expect(harness.transport.execs).toHaveLength(1)
    })

    it('runs one poll round at once and restarts inotify when the connection is alive', async () => {
      const harness = await createBackgroundedHarness()
      emitAppState('active')

      harness.service.handleResume({ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.ALIVE })
      await flush()

      expect([...harness.transport.statPaths].sort()).toEqual([DIR_A, FILE_A, DIR_B])
      expect(harness.transport.execs).toHaveLength(2)
    })

    it('polls nothing when the connection is lost', async () => {
      const harness = await createBackgroundedHarness()
      emitAppState('active')

      harness.service.handleResume({ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.LOST })
      await advance(LONG_ENOUGH_MS)

      expect(harness.transport.statPaths).toEqual([])
      expect(harness.transport.execs).toHaveLength(1)
    })

    it('ignores an alive outcome while still backgrounded', async () => {
      const harness = await createBackgroundedHarness()

      harness.service.handleResume({ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.ALIVE })
      await advance(LONG_ENOUGH_MS)

      expect(harness.transport.statPaths).toEqual([])
      expect(harness.transport.execs).toHaveLength(1)
    })
  })

  describe('file poll gating', () => {
    it('stats only the focused file watches on a tick', async () => {
      const harness = createHarness()
      await harness.watchFile(FILE_A)
      await harness.watchFile(FILE_B)
      harness.focus.isFileBFocused = false
      harness.transport.statPaths = []

      await advance(5000)

      expect(harness.transport.statPaths).toEqual([FILE_A])
    })

    it('stops scheduling when no file watch is focused', async () => {
      const harness = createHarness()
      await harness.watchFile()
      harness.focus.isFileAFocused = false

      await advance(LONG_ENOUGH_MS)

      expect(harness.transport.countStats(FILE_A)).toBe(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('restarts with an immediate stat on file focus', async () => {
      const harness = createHarness()
      await harness.watchFile()
      harness.focus.isFileAFocused = false
      await advance(LONG_ENOUGH_MS)
      harness.focus.isFileAFocused = true

      harness.service.notifyFileFocus({ hostId: HOST_ID })
      await flush()

      expect(harness.transport.countStats(FILE_A)).toBe(2)

      await advance(5000)

      expect(harness.transport.countStats(FILE_A)).toBe(3)
    })
  })

  describe('change detection', () => {
    it('records the first file stat as a baseline without reporting a change', async () => {
      const harness = createHarness()

      await harness.watchFile()

      expect(harness.transport.countStats(FILE_A)).toBe(1)
      expect(harness.onFileChange).not.toHaveBeenCalled()
    })

    it.each([
      { change: 'mtime', stat: { modifiedAtSeconds: 2, size: 1 } },
      { change: 'size', stat: { modifiedAtSeconds: 1, size: 2 } },
    ])('reports a changed file $change exactly once', async ({ stat }) => {
      const harness = createHarness()
      await harness.watchFile()
      harness.transport.stats.set(FILE_A, stat)

      await advance(10000)

      expect(harness.onFileChange).toHaveBeenCalledTimes(1)
      expect(harness.onFileChange).toHaveBeenCalledWith({
        mtime: stat.modifiedAtSeconds,
        path: FILE_A,
        size: stat.size,
      })
    })

    it('does not report an unchanged file', async () => {
      const harness = createHarness()
      await harness.watchFile()

      await advance(10000)

      expect(harness.transport.countStats(FILE_A)).toBe(3)
      expect(harness.onFileChange).not.toHaveBeenCalled()
    })

    it('does not list a directory whose mtime is unchanged', async () => {
      const harness = createHarness()
      await harness.watchDirectories()
      harness.listDirectory.mockClear()
      harness.onReconcile.mockClear()

      await advance(20000)

      expect(harness.listDirectory).not.toHaveBeenCalled()
      expect(harness.onReconcile).not.toHaveBeenCalled()
    })

    it('reconciles added and removed entries when a directory mtime changes', async () => {
      const harness = createHarness()
      const removed = createEntry({ name: 'old.md', size: 1 })
      const added = createEntry({ name: 'new.md', size: 2 })
      harness.listDirectory.mockResolvedValue([removed])
      await harness.watchDirectories()
      harness.onReconcile.mockClear()
      harness.listDirectory.mockResolvedValue([added])
      harness.transport.stats.set(DIR_A, { modifiedAtSeconds: 2, size: 1 })

      await advance(20000)

      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenCalledWith({
        added: [added],
        children: [added],
        path: DIR_A,
        removed: [removed],
        renamed: [],
      })
    })
  })

  describe('low power mode', () => {
    it('polls files every 15 s', async () => {
      const harness = createHarness({ isLowPowerModeEnabled: true })
      await harness.watchFile()

      await advance(14999)

      expect(harness.transport.countStats(FILE_A)).toBe(1)

      await advance(1)

      expect(harness.transport.countStats(FILE_A)).toBe(2)
    })

    it('polls directories every 60 s without inotify', async () => {
      const harness = createHarness({ isLowPowerModeEnabled: true })
      await harness.watchDirectories()

      await advance(59999)

      expect(harness.transport.countStats(DIR_A)).toBe(1)

      await advance(1)

      expect(harness.transport.countStats(DIR_A)).toBe(2)
    })

    it('polls directories every 360 s with live inotify', async () => {
      const harness = createHarness({ isInotifyAvailable: true, isLowPowerModeEnabled: true })
      await harness.watchDirectoriesWithLiveInotify()

      await advance(359999)

      expect(harness.transport.statPaths).toEqual([])

      await advance(1)

      expect(harness.transport.statPaths).toEqual([DIR_A, DIR_B])
    })

    it('keeps the inotify dirty debounce at 300 ms', async () => {
      const harness = createHarness({ isInotifyAvailable: true, isLowPowerModeEnabled: true })
      await harness.watchDirectoriesWithLiveInotify()
      harness.transport.execs[0].emit(`CREATE\t${DIR_A}/new.md\n`)

      await advance(299)

      expect(harness.transport.statPaths).toEqual([])

      await advance(1)

      expect(harness.transport.statPaths).toEqual([DIR_A])
    })
  })

  describe('transport close and swap', () => {
    it('stops all host activity when the transport closes', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await harness.watchFile()
      harness.transport.statPaths = []

      harness.transport.emitClose()
      await advance(LONG_ENOUGH_MS)

      expect(harness.transport.statPaths).toEqual([])
      expect(harness.transport.execs[0].cancel).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('starts one poll round and inotify on the new transport at once', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await harness.watchFile()
      harness.transport.emitClose()
      harness.transport.statPaths = []
      const nextTransport = new FakeTransport()

      harness.service.updateTransport({ hostId: HOST_ID, transport: nextTransport })
      await flush()

      expect([...nextTransport.statPaths].sort()).toEqual([DIR_A, FILE_A, DIR_B])
      expect(nextTransport.execs).toHaveLength(1)
      expect(harness.transport.statPaths).toEqual([])
    })
  })

  describe('closed transport', () => {
    const createClosedHarness = async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await harness.watchFile()
      harness.transport.emitClose()
      harness.transport.isExecFailing = true
      harness.transport.statPaths = []
      harness.paths.push('/srv/c')

      return harness
    }

    const notifyEverything = async (service: ChangeWatcherService): Promise<void> => {
      service.notifyDirectoryPathsChanged({ hostId: HOST_ID })
      service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: true })
      service.notifyFileFocus({ hostId: HOST_ID })
      service.handleResume({ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.ALIVE })
      await advance(LONG_ENOUGH_MS)
    }

    it('does not call exec, stat directories or schedule anything when notified', async () => {
      const harness = await createClosedHarness()

      await notifyEverything(harness.service)

      expect(harness.transport.execCallCount).toBe(1)
      expect(harness.transport.countStats(DIR_A)).toBe(0)
      expect(harness.transport.countStats('/srv/c')).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('does not stat watched files when notified', async () => {
      const harness = await createClosedHarness()

      await notifyEverything(harness.service)

      expect(harness.transport.countStats(FILE_A)).toBe(0)
    })

    it('polls once and restarts inotify on a new transport after being notified while closed', async () => {
      const harness = await createClosedHarness()
      await notifyEverything(harness.service)
      const nextTransport = new FakeTransport()

      harness.service.updateTransport({ hostId: HOST_ID, transport: nextTransport })
      await flush()

      expect([...nextTransport.statPaths].sort()).toEqual([DIR_A, FILE_A, DIR_B, '/srv/c'])
      expect(nextTransport.execs).toHaveLength(1)
    })
  })

  describe('exec throwing on a live transport', () => {
    it('leaves inotify stopped and re-arms the directory poll at 20 s without throwing', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      harness.transport.isExecFailing = true
      harness.paths.push('/srv/c')

      expect(() => {
        harness.service.notifyDirectoryPathsChanged({ hostId: HOST_ID })
      }).not.toThrow()
      await flush()
      harness.transport.statPaths = []
      await advance(19999)

      expect(harness.transport.statPaths).toEqual([])
      expect(harness.transport.execs).toHaveLength(1)
      expect(harness.transport.execs[0].cancel).toHaveBeenCalledTimes(1)

      await advance(1)

      expect(harness.transport.statPaths).toEqual([DIR_A, DIR_B, '/srv/c'])
    })
  })

  describe('inotify retry backoff', () => {
    const closeAndExpectRestartAfter = async (transport: FakeTransport, delayMs: number): Promise<void> => {
      const startCount = transport.execs.length
      transport.execs.at(-1)?.close()

      await advance(delayMs - 1)

      expect(transport.execs).toHaveLength(startCount)

      await advance(1)

      expect(transport.execs).toHaveLength(startCount + 1)
    }

    it('doubles the delay across restarts', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()

      await closeAndExpectRestartAfter(harness.transport, 2000)
      await closeAndExpectRestartAfter(harness.transport, 4000)
      await closeAndExpectRestartAfter(harness.transport, 8000)
    })

    it.each([
      { nextDelayMs: 2000, outcome: 'uses the first delay again after a healthy', runMs: 60000 },
      { nextDelayMs: 8000, outcome: 'keeps growing the delay after a short', runMs: 59999 },
    ])('$outcome exec of $runMs ms', async ({ nextDelayMs, runMs }) => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await closeAndExpectRestartAfter(harness.transport, 2000)
      await closeAndExpectRestartAfter(harness.transport, 4000)
      await advance(runMs)

      await closeAndExpectRestartAfter(harness.transport, nextDelayMs)
    })

    const changePathSet = async (harness: ReturnType<typeof createHarness>): Promise<void> => {
      harness.paths.push('/srv/c')
      harness.service.notifyDirectoryPathsChanged({ hostId: HOST_ID })
      await flush()
    }

    it('keeps the delay growing across a path change while a short-lived exec is up', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await closeAndExpectRestartAfter(harness.transport, 2000)

      await changePathSet(harness)

      expect(harness.transport.execs).toHaveLength(3)
      await closeAndExpectRestartAfter(harness.transport, 4000)
    })

    it.each([
      { nextDelayMs: 2000, outcome: 'starts from the first delay', runMs: 60000 },
      { nextDelayMs: 8000, outcome: 'carries the attempt', runMs: 59999 },
    ])('$outcome on a path change after the exec was up $runMs ms', async ({ nextDelayMs, runMs }) => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await closeAndExpectRestartAfter(harness.transport, 2000)
      await closeAndExpectRestartAfter(harness.transport, 4000)
      await advance(runMs)

      await changePathSet(harness)

      await closeAndExpectRestartAfter(harness.transport, nextDelayMs)
    })

    it('carries the waiting attempt on a path change during a retry wait', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      harness.transport.execs[0].close()
      await flush()

      await changePathSet(harness)

      expect(harness.transport.execs).toHaveLength(2)
      await closeAndExpectRestartAfter(harness.transport, 4000)
    })

    it('polls once at once when a retry restart starts inotify', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      harness.transport.execs[0].close()
      await advance(1999)

      expect(harness.transport.statPaths).toEqual([])

      await advance(1)

      expect(harness.transport.execs).toHaveLength(2)
      expect(harness.transport.statPaths).toEqual([DIR_A, DIR_B])
    })

    it.each([
      {
        stopAndRestart: (service: ChangeWatcherService) => {
          service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: false })
          service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: true })
        },
        stopReason: 'blur',
      },
      {
        stopAndRestart: (service: ChangeWatcherService) => {
          emitAppState('background')
          emitAppState('active')
          service.handleResume({ hostId: HOST_ID, outcome: ConnectionResumeOutcomeMapper.ALIVE })
        },
        stopReason: 'backgrounding',
      },
    ])('starts over at the first delay after a stop by $stopReason', async ({ stopAndRestart }) => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      await closeAndExpectRestartAfter(harness.transport, 2000)

      stopAndRestart(harness.service)
      await flush()

      await closeAndExpectRestartAfter(harness.transport, 2000)
    })
  })

  describe('overlapping directory listings', () => {
    const createDeferredListing = () => {
      let land: (children: TreeEntry[]) => void = () => undefined
      const listing = new Promise<TreeEntry[]>((resolve) => {
        land = resolve
      })

      return { land, listing }
    }

    const createBaselinedHarness = async (options: { isInotifyAvailable: boolean }) => {
      const harness = createHarness(options)
      harness.paths.splice(1)
      await harness.watchDirectories()
      harness.onReconcile.mockClear()

      return harness
    }

    const emitDirectoryEvent = async (transport: FakeTransport): Promise<void> => {
      transport.execs[0].emit(`CREATE\t${DIR_A}/new.md\n`)
      await advance(300)
    }

    it('discards an older listing that lands after a newer inotify-triggered one', async () => {
      const harness = await createBaselinedHarness({ isInotifyAvailable: true })
      const stale = createEntry({ name: 'stale.md', size: 1 })
      const newer = createEntry({ name: 'newer.md', size: 2 })
      const older = createDeferredListing()
      harness.listDirectory.mockReturnValueOnce(older.listing).mockResolvedValueOnce([newer])
      await emitDirectoryEvent(harness.transport)
      await emitDirectoryEvent(harness.transport)

      older.land([stale])
      await flush()

      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenCalledWith(expect.objectContaining({ children: [newer] }))

      // The next diff is taken against the newer children, so the stale ones were not recorded.
      await emitDirectoryEvent(harness.transport)

      expect(harness.onReconcile).toHaveBeenLastCalledWith(expect.objectContaining({ added: [], removed: [newer] }))
    })

    it('delivers an older listing while a newer one is in flight, then overwrites it with the newer one', async () => {
      const harness = await createBaselinedHarness({ isInotifyAvailable: true })
      const first = createEntry({ name: 'first.md', size: 1 })
      const second = createEntry({ name: 'second.md', size: 2 })
      const older = createDeferredListing()
      const newer = createDeferredListing()
      harness.listDirectory.mockReturnValueOnce(older.listing).mockReturnValueOnce(newer.listing)
      await emitDirectoryEvent(harness.transport)
      await emitDirectoryEvent(harness.transport)

      older.land([first])
      await flush()

      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenLastCalledWith(expect.objectContaining({ children: [first] }))

      newer.land([second])
      await flush()

      expect(harness.onReconcile).toHaveBeenCalledTimes(2)
      expect(harness.onReconcile).toHaveBeenLastCalledWith(
        expect.objectContaining({ added: [second], children: [second], removed: [first] }),
      )
    })

    it('delivers the older listing when the newer one failed', async () => {
      const harness = await createBaselinedHarness({ isInotifyAvailable: true })
      const entry = createEntry({ name: 'new.md', size: 1 })
      const older = createDeferredListing()
      harness.listDirectory.mockReturnValueOnce(older.listing).mockRejectedValueOnce(new Error('listing failed'))
      await emitDirectoryEvent(harness.transport)
      await emitDirectoryEvent(harness.transport)

      expect(harness.listDirectory).toHaveBeenLastCalledWith({ path: DIR_A, transport: harness.transport })
      expect(harness.onReconcile).not.toHaveBeenCalled()

      older.land([entry])
      await flush()

      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenCalledWith(expect.objectContaining({ children: [entry] }))
    })

    it('keeps an in-flight listing when a poll finds the mtime unchanged', async () => {
      const harness = await createBaselinedHarness({ isInotifyAvailable: true })
      const entry = createEntry({ name: 'new.md', size: 1 })
      const slow = createDeferredListing()
      harness.listDirectory.mockReturnValueOnce(slow.listing)
      await emitDirectoryEvent(harness.transport)
      harness.transport.statPaths = []
      harness.service.notifyDirectoryFocus({ hostId: HOST_ID, isFocused: true })
      await flush()

      expect(harness.transport.statPaths).toEqual([DIR_A])

      slow.land([entry])
      await flush()

      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenCalledWith(expect.objectContaining({ added: [entry] }))
    })

    it('discards a late listing from the old transport after a swap', async () => {
      const harness = await createBaselinedHarness({ isInotifyAvailable: false })
      const stale = createEntry({ name: 'stale.md', size: 1 })
      const newer = createEntry({ name: 'newer.md', size: 2 })
      const older = createDeferredListing()
      harness.listDirectory.mockReturnValueOnce(older.listing).mockResolvedValue([newer])
      harness.transport.stats.set(DIR_A, { modifiedAtSeconds: 2, size: 1 })
      await advance(20000)
      const nextTransport = new FakeTransport()
      nextTransport.stats.set(DIR_A, { modifiedAtSeconds: 3, size: 1 })
      harness.service.updateTransport({ hostId: HOST_ID, transport: nextTransport })
      await flush()

      older.land([stale])
      await flush()

      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenCalledWith(expect.objectContaining({ children: [newer] }))
    })
  })

  describe('directory baselines', () => {
    it('reports a file created in a newly expanded directory', async () => {
      const harness = createHarness({ isInotifyAvailable: true })
      await harness.watchDirectoriesWithLiveInotify()
      harness.paths.push('/srv/c')
      harness.service.notifyDirectoryPathsChanged({ hostId: HOST_ID })
      await flush()
      harness.onReconcile.mockClear()
      const created = createEntry({ name: 'new.md', size: 2 })
      harness.listDirectory.mockResolvedValue([created])

      harness.transport.execs[1].emit('CREATE\t/srv/c/new.md\n')
      await advance(300)

      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenCalledWith({
        added: [created],
        children: [created],
        path: '/srv/c',
        removed: [],
        renamed: [],
      })
    })

    it('lists only the paths without a baseline when the path set changes', async () => {
      const harness = createHarness()
      await harness.watchDirectories()
      harness.listDirectory.mockClear()
      harness.transport.statPaths = []
      harness.paths.push('/srv/c')

      harness.service.notifyDirectoryPathsChanged({ hostId: HOST_ID })
      await flush()

      expect(harness.transport.statPaths).toEqual(['/srv/c'])
      expect(harness.listDirectory.mock.calls).toEqual([[{ path: '/srv/c', transport: harness.transport }]])
    })

    it('lists a directory again on the next round after a failed listing', async () => {
      const harness = createHarness()
      harness.paths.splice(1)
      const entry = createEntry({ name: 'a.md', size: 1 })
      harness.listDirectory.mockRejectedValueOnce(new Error('listing failed')).mockResolvedValue([entry])
      await harness.watchDirectories()

      await advance(20000)

      expect(harness.listDirectory).toHaveBeenCalledTimes(2)
      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenCalledWith(expect.objectContaining({ added: [entry], path: DIR_A }))
    })

    it('does not let a baseline pending on the old transport block the first round on the new one', async () => {
      const harness = createHarness()
      harness.paths.splice(1)
      const entry = createEntry({ name: 'a.md', size: 1 })
      harness.listDirectory.mockReturnValueOnce(new Promise<TreeEntry[]>(() => undefined)).mockResolvedValue([entry])
      await harness.watchDirectories()
      const nextTransport = new FakeTransport()

      harness.service.updateTransport({ hostId: HOST_ID, transport: nextTransport })
      await flush()

      expect(nextTransport.statPaths).toEqual([DIR_A])
      expect(harness.onReconcile).toHaveBeenCalledTimes(1)
      expect(harness.onReconcile).toHaveBeenCalledWith(expect.objectContaining({ added: [entry], path: DIR_A }))
    })

    it('neither records nor reconciles a listing that lands after its watch was replaced', async () => {
      const harness = createHarness()
      harness.paths.splice(1)
      const entry = createEntry({ name: 'new.md', size: 1 })
      await harness.watchDirectories()
      harness.onReconcile.mockClear()
      let landStaleListing: (children: TreeEntry[]) => void = () => undefined
      harness.listDirectory
        .mockReturnValueOnce(
          new Promise<TreeEntry[]>((resolve) => {
            landStaleListing = resolve
          }),
        )
        .mockRejectedValueOnce(new Error('listing failed'))
        .mockResolvedValue([entry])
      harness.transport.stats.set(DIR_A, { modifiedAtSeconds: 2, size: 1 })
      await advance(20000)
      const onReplacementReconcile = vi.fn()
      harness.service.watchDirectories({
        getPaths: () => [...harness.paths],
        hostId: HOST_ID,
        isFocused: () => true,
        onReconcile: onReplacementReconcile,
        transport: harness.transport,
      })
      await flush()

      landStaleListing([entry])
      await flush()

      expect(harness.onReconcile).not.toHaveBeenCalled()
      expect(onReplacementReconcile).not.toHaveBeenCalled()

      await advance(20000)

      expect(onReplacementReconcile).toHaveBeenCalledTimes(1)
      expect(onReplacementReconcile).toHaveBeenCalledWith(expect.objectContaining({ added: [entry], path: DIR_A }))
    })

    it('does not start a second listing while a baseline is in flight', async () => {
      const harness = createHarness()
      harness.paths.splice(1)
      harness.listDirectory.mockReturnValue(new Promise<TreeEntry[]>(() => undefined))
      await harness.watchDirectories()

      harness.service.notifyDirectoryPathsChanged({ hostId: HOST_ID })
      await advance(20000)

      expect(harness.listDirectory).toHaveBeenCalledTimes(1)
    })
  })
})
