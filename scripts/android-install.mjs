import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const apkFile = fileURLToPath(new URL('../android/app/build/outputs/apk/debug/app-debug.apk', import.meta.url))
const packageJsonFile = fileURLToPath(new URL('../package.json', import.meta.url))

const fail = (message) => {
  console.error(message)
  process.exit(1)
}

const captureAdb = (args) => {
  try {
    return execFileSync('adb', args, { encoding: 'utf8' })
  } catch (error) {
    if (error.code === 'ENOENT') {
      fail('adb was not found on PATH; install the Android platform-tools')
    }

    throw error
  }
}

const listDeviceSerials = () => {
  const statusLines = captureAdb(['devices']).split('\n').slice(1)

  return statusLines
    .map((line) => {
      return line.trim().split('\t')
    })
    .filter(([serial, state]) => {
      return serial !== '' && state === 'device'
    })
    .map(([serial]) => {
      return serial
    })
}

const listAttachedDevices = (serials) => {
  return `attached:\n  ${serials.join('\n  ')}`
}

const resolveSerial = () => {
  const requestedSerial = process.argv[2] ?? process.env.ANDROID_SERIAL
  const serials = listDeviceSerials()

  if (serials.length === 0) {
    fail(
      'no Android device or emulator is attached\ncheck "adb devices" and that USB debugging is enabled on the phone',
    )
  }
  if (requestedSerial === undefined) {
    if (serials.length === 1) {
      return serials[0]
    }

    fail(
      `several Android devices are attached, pick one:\n  pnpm android-install <serial>\n\n${listAttachedDevices(serials)}`,
    )
  }
  if (!serials.includes(requestedSerial)) {
    fail(`device "${requestedSerial}" is not attached\n\n${listAttachedDevices(serials)}`)
  }

  return requestedSerial
}

const installApk = (serial) => {
  try {
    execFileSync('adb', ['-s', serial, 'install', '-r', apkFile], { stdio: 'inherit' })
  } catch (error) {
    process.exit(error.status ?? 1)
  }
}

if (!existsSync(apkFile)) {
  fail(`debug APK not found: ${apkFile}\nbuild it first: pnpm android-build`)
}

const serial = resolveSerial()
installApk(serial)

const version = JSON.parse(readFileSync(packageJsonFile, 'utf8')).version
console.log(`installed the Turnstone ${version} debug build on ${serial}`)
console.log('start it with: pnpm android   (over USB: pnpm start-usb)')
