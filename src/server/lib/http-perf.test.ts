import { describe, expect, it } from 'vitest'

import { extractServiceName } from './http-perf'

describe('extractServiceName', () => {
  describe('coingecko service pattern', () => {
    it('matches coingecko.com', () => {
      expect(extractServiceName('https://api.coingecko.com/api/v3/coins')).toBe(
        'coingecko',
      )
    })

    it('matches coingecko.com with www', () => {
      expect(extractServiceName('https://www.coingecko.com/en')).toBe(
        'coingecko',
      )
    })

    it('matches coingecko.com with query string', () => {
      expect(
        extractServiceName(
          'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd',
        ),
      ).toBe('coingecko')
    })

    it('matches coingecko case insensitively', () => {
      expect(extractServiceName('https://API.COINGECKO.COM/api/v3')).toBe(
        'coingecko',
      )
    })

    it('matches coingecko with URL object', () => {
      expect(
        extractServiceName(new URL('https://api.coingecko.com/api/v3/coins')),
      ).toBe('coingecko')
    })
  })

  describe('stooq service pattern', () => {
    it('matches stooq.com', () => {
      expect(extractServiceName('https://stooq.com/q/d/l/?s=btc.v')).toBe(
        'stooq',
      )
    })

    it('matches stooq.com with www', () => {
      expect(extractServiceName('https://www.stooq.com/q/?s=btc.v')).toBe(
        'stooq',
      )
    })

    it('matches stooq case insensitively', () => {
      expect(extractServiceName('https://STOOQ.COM/data')).toBe('stooq')
    })

    it('matches stooq with URL object', () => {
      expect(
        extractServiceName(new URL('https://stooq.com/q/d/l/?s=eth.v')),
      ).toBe('stooq')
    })
  })

  describe('fastnear service pattern', () => {
    it('matches fastnear in hostname', () => {
      expect(extractServiceName('https://api.fastnear.com/v1/accounts')).toBe(
        'fastnear',
      )
    })

    it('matches fastnear in path', () => {
      expect(extractServiceName('https://example.com/fastnear/api')).toBe(
        'fastnear',
      )
    })

    it('matches fastnear case insensitively', () => {
      expect(extractServiceName('https://API.FASTNEAR.COM/v1')).toBe('fastnear')
    })

    it('matches fastnear with URL object', () => {
      expect(
        extractServiceName(new URL('https://rpc.fastnear.com/status')),
      ).toBe('fastnear')
    })
  })

  describe('oneclick/chaindefuser service pattern', () => {
    it('matches 1click in hostname', () => {
      expect(extractServiceName('https://api.1click.io/swap')).toBe('oneclick')
    })

    it('matches oneclick in hostname', () => {
      expect(extractServiceName('https://oneclick.services/api')).toBe(
        'oneclick',
      )
    })

    it('matches chaindefuser in hostname', () => {
      expect(extractServiceName('https://api.chaindefuser.com/v1')).toBe(
        'oneclick',
      )
    })

    it('matches 1click case insensitively', () => {
      expect(extractServiceName('https://API.1CLICK.IO/swap')).toBe('oneclick')
    })

    it('matches chaindefuser case insensitively', () => {
      expect(extractServiceName('https://CHAINDEFUSER.com/api')).toBe(
        'oneclick',
      )
    })

    it('matches oneclick with URL object', () => {
      expect(extractServiceName(new URL('https://1click.near.org/api'))).toBe(
        'oneclick',
      )
    })

    it('matches pattern in path', () => {
      expect(extractServiceName('https://example.com/1click/endpoint')).toBe(
        'oneclick',
      )
    })
  })

  describe('unknown URLs (returns hostname)', () => {
    it('returns hostname for unknown service', () => {
      expect(extractServiceName('https://example.com/api/v1')).toBe(
        'example.com',
      )
    })

    it('returns hostname with subdomain', () => {
      expect(extractServiceName('https://api.example.com/data')).toBe(
        'api.example.com',
      )
    })

    it('returns hostname for github.com', () => {
      expect(extractServiceName('https://github.com/user/repo')).toBe(
        'github.com',
      )
    })

    it('returns hostname for localhost', () => {
      expect(extractServiceName('http://localhost:3000/api')).toBe('localhost')
    })

    it('returns hostname for IP address', () => {
      expect(extractServiceName('http://192.168.1.1:8080/api')).toBe(
        '192.168.1.1',
      )
    })

    it('returns hostname with URL object', () => {
      expect(
        extractServiceName(new URL('https://unknown-service.io/endpoint')),
      ).toBe('unknown-service.io')
    })
  })

  describe('invalid URLs (returns "unknown")', () => {
    it('returns unknown for empty string', () => {
      expect(extractServiceName('')).toBe('unknown')
    })

    it('returns unknown for malformed URL', () => {
      expect(extractServiceName('not-a-url')).toBe('unknown')
    })

    it('returns unknown for partial URL', () => {
      expect(extractServiceName('example.com/path')).toBe('unknown')
    })

    it('returns unknown for URL with only protocol', () => {
      expect(extractServiceName('https://')).toBe('unknown')
    })

    it('returns unknown for path-only string', () => {
      expect(extractServiceName('/api/v1/data')).toBe('unknown')
    })
  })

  describe('URL object vs string input', () => {
    it('produces same result for string and URL object (coingecko)', () => {
      const urlString = 'https://api.coingecko.com/api/v3/coins/bitcoin'
      const urlObject = new URL(urlString)

      expect(extractServiceName(urlString)).toBe(extractServiceName(urlObject))
    })

    it('produces same result for string and URL object (unknown)', () => {
      const urlString = 'https://random-api.com/v1/data'
      const urlObject = new URL(urlString)

      expect(extractServiceName(urlString)).toBe(extractServiceName(urlObject))
    })
  })

  describe('various URL formats', () => {
    it('handles URL with port number', () => {
      expect(extractServiceName('https://api.coingecko.com:443/api')).toBe(
        'coingecko',
      )
    })

    it('handles URL with authentication', () => {
      expect(
        extractServiceName('https://user:pass@api.coingecko.com/api'),
      ).toBe('coingecko')
    })

    it('handles URL with fragment', () => {
      expect(extractServiceName('https://stooq.com/data#section')).toBe('stooq')
    })

    it('handles HTTP protocol', () => {
      expect(extractServiceName('http://api.coingecko.com/api')).toBe(
        'coingecko',
      )
    })

    it('handles complex query strings', () => {
      expect(
        extractServiceName(
          'https://api.coingecko.com/api/v3/coins?ids=bitcoin,ethereum&vs_currencies=usd,eur&include_market_cap=true',
        ),
      ).toBe('coingecko')
    })

    it('handles deeply nested paths', () => {
      expect(
        extractServiceName(
          'https://api.coingecko.com/api/v3/coins/bitcoin/market_chart/range',
        ),
      ).toBe('coingecko')
    })
  })

  describe('pattern priority (first match wins)', () => {
    it('coingecko takes precedence over later patterns', () => {
      // This is a hypothetical URL that might match multiple patterns
      // Testing that the first matching pattern is returned
      expect(extractServiceName('https://coingecko.com')).toBe('coingecko')
    })
  })
})
