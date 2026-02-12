// eslint-disable-next-line node/prefer-node-protocol
import { Buffer } from 'buffer'

// Browser wallet libraries expect a global Buffer at runtime.
if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = Buffer
}
