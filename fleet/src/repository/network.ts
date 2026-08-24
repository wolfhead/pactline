export interface FleetGitNetwork {
  readonly proxy?: string
}

const PROXY_PROTOCOLS = new Set(['http:', 'https:', 'socks5:', 'socks5h:'])

export function resolveFleetGitNetwork(
  proxyEnvironmentName: string | undefined,
  environment: NodeJS.ProcessEnv,
): FleetGitNetwork {
  if (proxyEnvironmentName === undefined) return {}
  const value = environment[proxyEnvironmentName]
  if (value === undefined || value.trim() === '') {
    throw new Error(`service.git.proxyEnv references unavailable environment variable: ${proxyEnvironmentName}`)
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim())) {
    throw new Error('service.git.proxyEnv must reference an absolute proxy URL')
  }
  let proxy: URL
  try {
    proxy = new URL(value.trim())
  } catch {
    throw new Error('service.git.proxyEnv must reference an absolute proxy URL')
  }
  if (!PROXY_PROTOCOLS.has(proxy.protocol) || proxy.hostname === '') {
    throw new Error('service.git.proxyEnv must reference an HTTP, HTTPS, or SOCKS proxy URL')
  }
  if (proxy.username !== '' || proxy.password !== '') {
    throw new Error('service.git.proxyEnv must reference a proxy URL without credentials')
  }
  if ((proxy.pathname !== '' && proxy.pathname !== '/') || proxy.search !== '' || proxy.hash !== '') {
    throw new Error('service.git.proxyEnv must reference a proxy origin without a path, query, or fragment')
  }
  return { proxy: proxy.toString().replace(/\/$/, '') }
}

export function applyFleetGitNetwork(
  environment: NodeJS.ProcessEnv,
  network: FleetGitNetwork,
): NodeJS.ProcessEnv {
  if (network.proxy === undefined) return environment
  return {
    ...environment,
    HTTP_PROXY: network.proxy,
    HTTPS_PROXY: network.proxy,
    ALL_PROXY: network.proxy,
    http_proxy: network.proxy,
    https_proxy: network.proxy,
    all_proxy: network.proxy,
  }
}

function escaped(value: string): RegExp {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')
}

export function sanitizeFleetGitDiagnostic(value: string, proxy: string | undefined): string {
  if (proxy === undefined) return value
  const parsed = new URL(proxy)
  const sensitive = [proxy, parsed.host, parsed.hostname]
    .filter((item, index, values) => item !== '' && values.indexOf(item) === index)
    .sort((first, second) => second.length - first.length)
  return sensitive.reduce(
    (diagnostic, item) => diagnostic.replace(escaped(item), '[configured Git proxy]'),
    value,
  )
}
