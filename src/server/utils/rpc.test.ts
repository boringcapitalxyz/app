import { describe, expect, it } from 'vitest'

import { decodeJsonFromBytes, encodeArgsBase64 } from './rpc'

describe('rpc', () => {
  describe('encodeArgsBase64', () => {
    it('encodes a simple object', () => {
      const input = { foo: 'bar' }
      const encoded = encodeArgsBase64(input)
      expect(encoded).toBe(Buffer.from('{"foo":"bar"}').toString('base64'))
    })

    it('encodes nested objects', () => {
      const input = {
        user: {
          name: 'Alice',
          preferences: {
            theme: 'dark',
            notifications: true,
          },
        },
      }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual(input)
    })

    it('encodes arrays', () => {
      const input = [1, 2, 3, 'a', 'b', 'c']
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual(input)
    })

    it('encodes arrays of objects', () => {
      const input = [
        { id: 1, name: 'first' },
        { id: 2, name: 'second' },
      ]
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual(input)
    })

    it('encodes an empty object', () => {
      const input = {}
      const encoded = encodeArgsBase64(input)
      expect(encoded).toBe(Buffer.from('{}').toString('base64'))
    })

    it('encodes an empty array', () => {
      const input: Array<unknown> = []
      const encoded = encodeArgsBase64(input)
      expect(encoded).toBe(Buffer.from('[]').toString('base64'))
    })

    it('encodes null', () => {
      const encoded = encodeArgsBase64(null)
      expect(encoded).toBe(Buffer.from('null').toString('base64'))
    })

    it('encodes primitive values', () => {
      expect(encodeArgsBase64(42)).toBe(Buffer.from('42').toString('base64'))
      expect(encodeArgsBase64('hello')).toBe(
        Buffer.from('"hello"').toString('base64'),
      )
      expect(encodeArgsBase64(true)).toBe(
        Buffer.from('true').toString('base64'),
      )
      expect(encodeArgsBase64(false)).toBe(
        Buffer.from('false').toString('base64'),
      )
    })

    it('encodes unicode strings', () => {
      const input = { message: 'Hello, world!' }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual(input)
    })

    it('encodes emojis and special characters', () => {
      const input = { emoji: 'Test message here', special: '\n\t\r' }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(
        Buffer.from(encoded, 'base64').toString('utf-8'),
      )
      expect(decoded).toEqual(input)
    })

    it('encodes Chinese characters', () => {
      const input = { greeting: 'Chinese text here' }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(
        Buffer.from(encoded, 'base64').toString('utf-8'),
      )
      expect(decoded).toEqual(input)
    })

    it('encodes large objects', () => {
      const largeArray = Array.from({ length: 1000 }, (_, i) => ({
        id: i,
        name: `item-${i}`,
        data: {
          value: Math.random(),
          timestamp: Date.now(),
          tags: ['a', 'b', 'c'],
        },
      }))
      const input = { items: largeArray }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual(input)
      expect(decoded.items).toHaveLength(1000)
    })

    it('encodes objects with numeric keys', () => {
      const input = { 0: 'zero', 1: 'one', 2: 'two' }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual(input)
    })

    it('encodes deeply nested structures', () => {
      const input = {
        level1: {
          level2: {
            level3: {
              level4: {
                level5: { value: 'deep' },
              },
            },
          },
        },
      }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual(input)
      expect(decoded.level1.level2.level3.level4.level5.value).toBe('deep')
    })
  })

  describe('decodeJsonFromBytes', () => {
    it('decodes a simple object from bytes', () => {
      const json = { foo: 'bar' }
      const bytes = Array.from(Buffer.from(JSON.stringify(json)))
      const decoded = decodeJsonFromBytes(bytes)
      expect(decoded).toEqual(json)
    })

    it('decodes nested objects', () => {
      const json = {
        user: {
          name: 'Bob',
          settings: { active: true },
        },
      }
      const bytes = Array.from(Buffer.from(JSON.stringify(json)))
      const decoded = decodeJsonFromBytes(bytes)
      expect(decoded).toEqual(json)
    })

    it('decodes arrays', () => {
      const json = [1, 2, 3, 'x', 'y', 'z']
      const bytes = Array.from(Buffer.from(JSON.stringify(json)))
      const decoded = decodeJsonFromBytes(bytes)
      expect(decoded).toEqual(json)
    })

    it('decodes an empty object', () => {
      const bytes = Array.from(Buffer.from('{}'))
      const decoded = decodeJsonFromBytes(bytes)
      expect(decoded).toEqual({})
    })

    it('decodes an empty array', () => {
      const bytes = Array.from(Buffer.from('[]'))
      const decoded = decodeJsonFromBytes(bytes)
      expect(decoded).toEqual([])
    })

    it('decodes null', () => {
      const bytes = Array.from(Buffer.from('null'))
      const decoded = decodeJsonFromBytes(bytes)
      expect(decoded).toBeNull()
    })

    it('decodes primitive values', () => {
      expect(decodeJsonFromBytes(Array.from(Buffer.from('42')))).toBe(42)
      expect(decodeJsonFromBytes(Array.from(Buffer.from('"hello"')))).toBe(
        'hello',
      )
      expect(decodeJsonFromBytes(Array.from(Buffer.from('true')))).toBe(true)
      expect(decodeJsonFromBytes(Array.from(Buffer.from('false')))).toBe(false)
    })

    it('decodes unicode strings', () => {
      const json = { message: 'Hello, world!' }
      const bytes = Array.from(Buffer.from(JSON.stringify(json), 'utf-8'))
      const decoded = decodeJsonFromBytes(bytes)
      expect(decoded).toEqual(json)
    })

    it('decodes Chinese characters', () => {
      const json = { text: 'Chinese text here' }
      const bytes = Array.from(Buffer.from(JSON.stringify(json), 'utf-8'))
      const decoded = decodeJsonFromBytes(bytes)
      expect(decoded).toEqual(json)
    })

    it('decodes large objects', () => {
      const largeArray = Array.from({ length: 1000 }, (_, i) => ({
        id: i,
        value: `value-${i}`,
      }))
      const json = { items: largeArray }
      const bytes = Array.from(Buffer.from(JSON.stringify(json)))
      const decoded = decodeJsonFromBytes(bytes) as { items: Array<unknown> }
      expect(decoded.items).toHaveLength(1000)
      expect(decoded).toEqual(json)
    })

    it('throws on invalid JSON bytes', () => {
      const invalidBytes = Array.from(Buffer.from('not valid json'))
      expect(() => decodeJsonFromBytes(invalidBytes)).toThrow()
    })

    it('throws on empty byte array', () => {
      expect(() => decodeJsonFromBytes([])).toThrow()
    })
  })

  describe('round-trip encoding/decoding', () => {
    const roundTrip = (input: unknown): unknown => {
      const encoded = encodeArgsBase64(input)
      const jsonString = Buffer.from(encoded, 'base64').toString('utf-8')
      const bytes = Array.from(Buffer.from(jsonString, 'utf-8'))
      return decodeJsonFromBytes(bytes)
    }

    it('preserves simple objects through round-trip', () => {
      const input = { key: 'value', number: 123 }
      expect(roundTrip(input)).toEqual(input)
    })

    it('preserves nested objects through round-trip', () => {
      const input = {
        outer: {
          inner: {
            value: 'deep',
            array: [1, 2, 3],
          },
        },
      }
      expect(roundTrip(input)).toEqual(input)
    })

    it('preserves arrays through round-trip', () => {
      const input = [{ id: 1 }, { id: 2 }, [1, 2, [3, 4]], 'string', null, true]
      expect(roundTrip(input)).toEqual(input)
    })

    it('preserves empty structures through round-trip', () => {
      expect(roundTrip({})).toEqual({})
      expect(roundTrip([])).toEqual([])
    })

    it('preserves null through round-trip', () => {
      expect(roundTrip(null)).toBeNull()
    })

    it('preserves primitives through round-trip', () => {
      expect(roundTrip(42)).toBe(42)
      expect(roundTrip('hello')).toBe('hello')
      expect(roundTrip(true)).toBe(true)
      expect(roundTrip(false)).toBe(false)
    })

    it('preserves unicode through round-trip', () => {
      const input = {
        russian: 'Russian text here',
        japanese: 'Japanese text here',
        arabic: 'Arabic text here',
        mixed: 'Mix of scripts here',
      }
      expect(roundTrip(input)).toEqual(input)
    })

    it('preserves special characters through round-trip', () => {
      const input = {
        newlines: 'line1\nline2\nline3',
        tabs: 'col1\tcol2\tcol3',
        quotes: 'He said "hello"',
        backslash: 'path\\to\\file',
      }
      expect(roundTrip(input)).toEqual(input)
    })

    it('preserves large objects through round-trip', () => {
      const input = {
        items: Array.from({ length: 500 }, (_, i) => ({
          id: i,
          name: `item-${i}`,
          nested: {
            a: i * 2,
            b: i * 3,
            tags: [`tag-${i}-1`, `tag-${i}-2`],
          },
        })),
      }
      const result = roundTrip(input) as { items: Array<unknown> }
      expect(result.items).toHaveLength(500)
      expect(result).toEqual(input)
    })

    it('preserves floating point numbers through round-trip', () => {
      const input = {
        pi: 3.14159265359,
        negative: -123.456,
        scientific: 1.23e10,
        zero: 0,
      }
      expect(roundTrip(input)).toEqual(input)
    })

    it('preserves objects with mixed value types through round-trip', () => {
      const input = {
        string: 'text',
        number: 42,
        float: 3.14,
        boolean: true,
        nullValue: null,
        array: [1, 'two', false],
        nested: { a: 1, b: { c: 2 } },
      }
      expect(roundTrip(input)).toEqual(input)
    })
  })

  describe('edge cases', () => {
    it('handles objects with undefined values (JSON serialization)', () => {
      const input = { a: 1, b: undefined, c: 3 }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual({ a: 1, c: 3 })
      expect('b' in decoded).toBe(false)
    })

    it('handles arrays with undefined values (JSON serialization)', () => {
      const input = [1, undefined, 3]
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded).toEqual([1, null, 3])
    })

    it('handles very long strings', () => {
      const longString = 'a'.repeat(100000)
      const input = { data: longString }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded.data).toBe(longString)
      expect(decoded.data.length).toBe(100000)
    })

    it('handles objects with empty string keys', () => {
      const input = { '': 'empty key' }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded['']).toBe('empty key')
    })

    it('handles Date objects (serialized as ISO strings)', () => {
      const date = new Date('2025-01-15T12:00:00.000Z')
      const input = { timestamp: date }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded.timestamp).toBe('2025-01-15T12:00:00.000Z')
    })

    it('handles objects with numeric string values', () => {
      const input = { value: '12345' }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded.value).toBe('12345')
      expect(typeof decoded.value).toBe('string')
    })

    it('handles BigInt-like string values', () => {
      const input = { bigNumber: '9007199254740993' }
      const encoded = encodeArgsBase64(input)
      const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString())
      expect(decoded.bigNumber).toBe('9007199254740993')
    })

    it('handles base64-encoded output being valid base64', () => {
      const input = { test: 'value' }
      const encoded = encodeArgsBase64(input)
      expect(() => Buffer.from(encoded, 'base64')).not.toThrow()
      const reEncoded = Buffer.from(
        Buffer.from(encoded, 'base64').toString(),
      ).toString('base64')
      expect(reEncoded).toBe(encoded)
    })
  })
})
