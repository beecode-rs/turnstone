import { type DebugFunction } from 'ssh2'

import { config } from '#src/util/config'
import { constant } from '#src/util/constant'

type TraceableSocket = {
  off?: (event: string, listener: (arg?: unknown) => void) => unknown
  on?: (event: string, listener: (arg?: unknown) => void) => unknown
  once?: (event: string, listener: (arg?: unknown) => void) => unknown
  removeListener?: (event: string, listener: (arg?: unknown) => void) => unknown
}

type SocketHoldingClient = {
  _sock?: TraceableSocket
}

export type Ssh2SocketProbeSnapshot = {
  firstChunkHex: string | null
  lastError: string | null
  receivedBytes: number
}

export type Ssh2SocketProbe = {
  detach: () => void
  snapshot: () => Ssh2SocketProbeSnapshot
}

export class Ssh2Debug {
  isEnabled(): boolean {
    return config.isDev
  }

  logClientError(params: { error: Error }): void {
    const { error } = params

    this._log(`client error event: ${String(error)}`)
  }

  probeSocket(params: { client: unknown }): Ssh2SocketProbe | null {
    const { client } = params
    const socket = (client as SocketHoldingClient)._sock
    if (!socket || typeof socket.on !== 'function') {
      this._log('socket probe unavailable: no socket exposed yet')

      return null
    }
    const snapshot: Ssh2SocketProbeSnapshot = {
      firstChunkHex: null,
      lastError: null,
      receivedBytes: 0,
    }
    const onFirstData = (chunk?: unknown): void => {
      if (!(chunk instanceof Uint8Array)) {
        return
      }
      snapshot.firstChunkHex = this._toHexPreview(chunk)
      this._log(`socket first data chunk (${snapshot.firstChunkHex})`)
    }
    const onData = (chunk?: unknown): void => {
      if (chunk instanceof Uint8Array) {
        snapshot.receivedBytes += chunk.byteLength
      }
    }
    const onClose = (hadError?: unknown): void => {
      this._log(`socket close event (hadError=${String(hadError)})`)
    }
    const onEnd = (): void => {
      this._log('socket end event')
    }
    const onError = (err?: unknown): void => {
      snapshot.lastError = String(err)
      this._log(`socket error event: ${snapshot.lastError}`)
    }
    socket.once?.('data', onFirstData)
    socket.on('data', onData)
    socket.on('close', onClose)
    socket.on('end', onEnd)
    socket.on('error', onError)

    return {
      detach: () => {
        this._removeSocketListener({ event: 'data', listener: onFirstData, socket })
        this._removeSocketListener({ event: 'data', listener: onData, socket })
        this._removeSocketListener({ event: 'close', listener: onClose, socket })
        this._removeSocketListener({ event: 'end', listener: onEnd, socket })
        this._removeSocketListener({ event: 'error', listener: onError, socket })
      },
      snapshot: () => {
        return { ...snapshot }
      },
    }
  }

  toDebugLogger(): DebugFunction | undefined {
    if (!this.isEnabled()) {
      return undefined
    }

    return (message: string) => {
      this._log(message)
    }
  }

  toHandshakeFailureHint(params: {
    firstChunkHex: string | null
    host: string
    port: number
    receivedBytes: number
  }): string {
    const { firstChunkHex, host, port, receivedBytes } = params
    const target = `${host}:${String(port)}`
    if (receivedBytes === 0) {
      return `${target} accepted the TCP connection but sent no SSH banner - it is likely not an SSH server, a firewall or middlebox is interfering, or the connection was closed before the server responded`
    }
    if (firstChunkHex !== null && !this._toFirstChunkStartsWithSshBanner(firstChunkHex)) {
      return `${target} sent ${String(receivedBytes)} bytes of non-SSH data starting with ${firstChunkHex} - the target is not an SSH server on this port`
    }

    return `${target} sent an SSH banner (${String(receivedBytes)} bytes received) but the handshake did not complete`
  }

  protected _removeSocketListener(params: {
    event: string
    listener: (arg?: unknown) => void
    socket: TraceableSocket
  }): void {
    const { event, listener, socket } = params
    if (typeof socket.off === 'function') {
      socket.off(event, listener)

      return
    }
    socket.removeListener?.(event, listener)
  }

  protected _log(message: string): void {
    if (!this.isEnabled()) {
      return
    }
    // eslint-disable-next-line no-console -- dev-only transport trace surfaced in Metro logs
    console.log(`${constant.ssh.debug.logPrefix} ${message}`)
  }

  protected _toFirstChunkStartsWithSshBanner(firstChunkHex: string): boolean {
    if (firstChunkHex.length < 8) {
      return false
    }

    return firstChunkHex.startsWith('5353482d')
  }

  protected _toHexPreview(chunk: Uint8Array): string {
    const previewBytes = chunk.subarray(0, constant.ssh.debug.firstChunkPreviewBytes)

    return Array.from(previewBytes, (byte) => {
      return byte.toString(16).padStart(2, '0')
    }).join('')
  }
}
