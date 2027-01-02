import { describe, expect, it } from 'vitest';
import { validateWireGuardConfig } from '../src/engine/wireGuardConfig';

const validConfig = `[Interface]
Address = 10.0.0.2/32
PrivateKey = AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=

[Peer]
PublicKey = AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=
Endpoint = vpn.example.net:51820
AllowedIPs = 0.0.0.0/0, ::/0
`;

describe('WireGuard config validation', () => {
  it('accepts a complete tunnel config', () => {
    expect(() => validateWireGuardConfig(validConfig)).not.toThrow();
  });

  it('rejects missing peer data, malformed keys, and command hooks', () => {
    expect(() => validateWireGuardConfig(validConfig.replace('AllowedIPs = 0.0.0.0/0, ::/0', 'AllowedIPs ='))).toThrow(
      'cannot be empty',
    );
    expect(() => validateWireGuardConfig(validConfig.replace('PublicKey = AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', 'PublicKey = invalid'))).toThrow(
      'valid 32-byte base64 key',
    );
    expect(() => validateWireGuardConfig(`${validConfig}\nPostUp = whoami`)).toThrow('not supported for safety');
  });
});
