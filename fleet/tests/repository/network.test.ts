import { describe, expect, it } from 'vitest'
import {
  applyFleetGitNetwork,
  resolveFleetGitNetwork,
  sanitizeFleetGitDiagnostic,
} from '../../src/repository/network.js'

describe('Fleet Git network policy', () => {
  it.each([
    'http://127.0.0.1:7897',
    'https://proxy.example.test:8443',
    'socks5://127.0.0.1:1080',
    'socks5h://proxy.example.test:1080',
  ])('accepts a credential-free proxy URL: %s', proxy => {
    expect(resolveFleetGitNetwork('FLEET_GIT_PROXY', { FLEET_GIT_PROXY: proxy })).toEqual({ proxy })
  })

  it.each([
    ['', 'unavailable environment variable'],
    ['proxy.example.test:8080', 'absolute proxy URL'],
    ['ftp://proxy.example.test', 'HTTP, HTTPS, or SOCKS'],
    [`http://user:secret${String.fromCharCode(64)}proxy.example.test`, 'without credentials'],
    ['http://proxy.example.test/path', 'without a path'],
  ])('rejects an invalid proxy value without returning it: %s', (proxy, message) => {
    expect(() => resolveFleetGitNetwork('FLEET_GIT_PROXY', { FLEET_GIT_PROXY: proxy })).toThrow(message)
  })

  it('adds the configured proxy only to the provided Git child environment', () => {
    const source = { PATH: '/test/bin', PRIVATE_SERVICE_VALUE: 'do-not-copy' }
    const child = applyFleetGitNetwork({ PATH: source.PATH }, { proxy: 'http://127.0.0.1:7897' })

    expect(child).toMatchObject({
      PATH: '/test/bin',
      HTTP_PROXY: 'http://127.0.0.1:7897',
      HTTPS_PROXY: 'http://127.0.0.1:7897',
      ALL_PROXY: 'http://127.0.0.1:7897',
      http_proxy: 'http://127.0.0.1:7897',
      https_proxy: 'http://127.0.0.1:7897',
      all_proxy: 'http://127.0.0.1:7897',
    })
    expect(child.PRIVATE_SERVICE_VALUE).toBeUndefined()
    expect(source).toEqual({ PATH: '/test/bin', PRIVATE_SERVICE_VALUE: 'do-not-copy' })
  })

  it('redacts the configured proxy origin from Git diagnostics', () => {
    const diagnostic = 'fatal: unable to access via http://127.0.0.1:7897: failed to connect to 127.0.0.1 port 7897'
    const sanitized = sanitizeFleetGitDiagnostic(diagnostic, 'http://127.0.0.1:7897')

    expect(sanitized).not.toContain('http://127.0.0.1:7897')
    expect(sanitized).not.toContain('127.0.0.1')
    expect(sanitized).toContain('[configured Git proxy]')
  })
})
