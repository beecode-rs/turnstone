// Supplements: ../ssh2-client-base.ts
// Covers: exec channel termination on cancel, the keepalive interval in the ssh2 connect config and
// socket probe detaching on ready, against a faked ssh2 Client.
// contract.yaml cannot express vi.mock module fakes or event-driven call ordering, hence this Vitest file.

import { EventEmitter } from 'node:events'
import { type ConnectConfig } from 'ssh2'
import { describe, expect, it, vi } from 'vitest'

import { type SshTransportParams } from '#src/business/model/ssh-transport'
import { Ssh2ClientBase } from '#src/lib/ssh2-client-base'
import { constant } from '#src/util/constant'

type ExecCallback = (err: Error | undefined, channel: unknown) => void

const mockSsh2 = vi.hoisted(() => {
  return { clients: [] as unknown[] }
})

vi.mock('ssh2', async () => {
  const { EventEmitter: Emitter } = await import('node:events')

  class Client extends Emitter {
    _sock = new Emitter()
    execCallback: ExecCallback | undefined
    socketDataListenersWhileConnecting = 0

    constructor() {
      super()
      mockSsh2.clients.push(this)
    }

    connect(): void {
      this.emit('connect')
      this.socketDataListenersWhileConnecting = this._sock.listenerCount('data')
      this.emit('ready')
    }

    exec(_command: string, callback: ExecCallback): void {
      this.execCallback = callback
    }
  }

  return { Client }
})

type FakeClient = {
  _sock: EventEmitter
  execCallback: ExecCallback | undefined
  socketDataListenersWhileConnecting: number
}

class TestSsh2Client extends Ssh2ClientBase {
  toConnectConfig(connection: SshTransportParams): ConnectConfig {
    return this._toConnectConfig(connection)
  }
}

const CONNECTION: SshTransportParams = { host: 'example.test', password: 'secret', port: 22, username: 'user' }

const createConnectedClient = async (): Promise<{ client: TestSsh2Client; fake: FakeClient }> => {
  const client = new TestSsh2Client({ hostVerifier: () => {} })
  await client.connect({ connection: CONNECTION })

  return { client, fake: mockSsh2.clients.at(-1) as FakeClient }
}

const createChannel = (params: { isSignalThrowing: boolean }) => {
  const calls: string[] = []
  const channel = Object.assign(new EventEmitter(), {
    close: () => {
      calls.push('close')
    },
    signal: (name: string) => {
      calls.push(`signal ${name}`)
      if (params.isSignalThrowing) {
        throw new Error('channel is not open')
      }
    },
    stderr: new EventEmitter(),
  })

  return { calls, channel }
}

const startExec = (client: TestSsh2Client) => {
  return client.exec({ command: 'sleep 60', onStderrChunk: () => {}, onStdoutChunk: () => {} })
}

describe('Ssh2ClientBase', () => {
  describe('exec cancel', () => {
    it.each([false, true])('sends TERM then closes an open channel (signal throws: %s)', async (isSignalThrowing) => {
      const { client, fake } = await createConnectedClient()
      const { calls, channel } = createChannel({ isSignalThrowing })
      const handle = startExec(client)
      fake.execCallback?.(undefined, channel)

      handle.cancel()

      expect(calls).toEqual(['signal TERM', 'close'])
      channel.emit('close')
      await expect(handle.result).resolves.toMatchObject({ isCancelled: true })
    })

    it.each([false, true])(
      'sends TERM then closes a channel that opens after the cancel (signal throws: %s)',
      async (isSignalThrowing) => {
        const { client, fake } = await createConnectedClient()
        const { calls, channel } = createChannel({ isSignalThrowing })
        const handle = startExec(client)

        handle.cancel()
        expect(calls).toEqual([])
        fake.execCallback?.(undefined, channel)

        expect(calls).toEqual(['signal TERM', 'close'])
        channel.emit('close')
        await expect(handle.result).resolves.toMatchObject({ isCancelled: true })
      },
    )
  })

  describe('connect config', () => {
    it('uses the keepalive interval from the transport params', () => {
      const client = new TestSsh2Client({ hostVerifier: () => {} })

      const config = client.toConnectConfig({ ...CONNECTION, keepaliveIntervalMs: 30000 })

      expect(config.keepaliveInterval).toBe(30000)
    })

    it('falls back to the default keepalive interval', () => {
      const client = new TestSsh2Client({ hostVerifier: () => {} })

      expect(client.toConnectConfig(CONNECTION).keepaliveInterval).toBe(constant.ssh.keepaliveIntervalMs)
    })
  })

  describe('socket probe', () => {
    it('is detached from the socket on ready', async () => {
      const { fake } = await createConnectedClient()

      expect(fake.socketDataListenersWhileConnecting).toBeGreaterThan(0)
      expect(fake._sock.eventNames()).toEqual([])
    })
  })
})
