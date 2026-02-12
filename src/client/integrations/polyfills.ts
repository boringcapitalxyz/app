import { Buffer } from 'node:buffer'

// Browser wallet libraries expect a global Buffer at runtime.
if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = Buffer
}
