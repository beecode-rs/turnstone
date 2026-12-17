import { type ConfigPlugin } from 'expo/config-plugins'

const DEV_ANDROID_PACKAGE_SUFFIX = '.dev'
const DEV_NAME_SUFFIX = ' (dev)'
const DEV_SCHEME_SUFFIX = '-dev'
const DEV_SLUG_SUFFIX = '-dev'

const appendSuffix = (value: string, suffix: string): string => {
  if (value.endsWith(suffix)) {
    return value
  }

  return `${value}${suffix}`
}

const isLocalDevBuild = (): boolean => {
  return process.env.CI !== 'true' && process.env.TURNSTONE_RELEASE_BUILD !== '1'
}

const withAppIdentity: ConfigPlugin = (config) => {
  if (!isLocalDevBuild()) {
    return config
  }

  config.name = appendSuffix(config.name, DEV_NAME_SUFFIX)
  config.slug = appendSuffix(config.slug, DEV_SLUG_SUFFIX)
  if (typeof config.scheme === 'string') {
    config.scheme = appendSuffix(config.scheme, DEV_SCHEME_SUFFIX)
  }
  if (config.android?.package) {
    config.android.package = appendSuffix(config.android.package, DEV_ANDROID_PACKAGE_SUFFIX)
  }

  return config
}

export default withAppIdentity
