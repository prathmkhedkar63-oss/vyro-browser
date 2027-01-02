const keyPattern = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;

export function validateWireGuardConfig(config: string): void {
  if (!config.trim()) throw new Error('Choose a non-empty WireGuard configuration.');
  if (config.length > 65536) throw new Error('WireGuard configuration exceeds the 64 KiB limit.');

  let section: 'interface' | 'peer' | null = null;
  let interfaceCount = 0;
  let interfacePrivateKey = false;
  let interfaceAddress = false;
  const peers: Array<{ publicKey: boolean; endpoint: boolean; allowedIps: boolean }> = [];

  for (const rawLine of config.split(/\r?\n/)) {
    const line = rawLine.split('#', 1)[0].trim();
    if (!line) continue;

    const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
    if (sectionMatch) {
      const name = sectionMatch[1].toLowerCase();
      if (name === 'interface') {
        interfaceCount += 1;
        if (interfaceCount > 1) throw new Error('WireGuard configuration must contain one [Interface] section.');
        section = 'interface';
      } else if (name === 'peer') {
        section = 'peer';
        peers.push({ publicKey: false, endpoint: false, allowedIps: false });
      } else {
        throw new Error(`Unsupported WireGuard section: [${sectionMatch[1]}].`);
      }
      continue;
    }

    if (!section) throw new Error('WireGuard settings must be inside an [Interface] or [Peer] section.');
    const equals = line.indexOf('=');
    if (equals < 1) throw new Error('WireGuard configuration contains a malformed setting.');

    const key = line.slice(0, equals).trim().toLowerCase();
    const value = line.slice(equals + 1).trim();
    if (!value) throw new Error(`WireGuard setting "${key}" cannot be empty.`);
    if (['preup', 'postup', 'predown', 'postdown', 'saveconfig'].includes(key)) {
      throw new Error(`WireGuard setting "${key}" is not supported for safety.`);
    }

    if (section === 'interface') {
      if (key === 'privatekey') {
        if (!keyPattern.test(value)) throw new Error('WireGuard PrivateKey must be a valid 32-byte base64 key.');
        interfacePrivateKey = true;
      } else if (key === 'address') {
        interfaceAddress = true;
      }
      continue;
    }

    const peer = peers[peers.length - 1];
    if (key === 'publickey') {
      if (!keyPattern.test(value)) throw new Error('WireGuard PublicKey must be a valid 32-byte base64 key.');
      peer.publicKey = true;
    } else if (key === 'endpoint') {
      const separator = value.lastIndexOf(':');
      const host = value.slice(0, separator);
      const port = Number(value.slice(separator + 1));
      if (separator < 1 || !host || !Number.isInteger(port) || port < 1 || port > 65535 || /\s/.test(host)) {
        throw new Error('WireGuard Endpoint must contain a host and a port from 1 to 65535.');
      }
      if (host.startsWith('[') !== host.endsWith(']')) {
        throw new Error('IPv6 WireGuard endpoints must use brackets, for example [2001:db8::1]:51820.');
      }
      if (host.includes(':') && !(host.startsWith('[') && host.endsWith(']'))) {
        throw new Error('IPv6 WireGuard endpoints must use brackets, for example [2001:db8::1]:51820.');
      }
      peer.endpoint = true;
    } else if (key === 'allowedips') {
      if (value.split(',').some((ip) => !ip.trim())) throw new Error('WireGuard AllowedIPs cannot contain empty entries.');
      peer.allowedIps = true;
    }
  }

  if (interfaceCount !== 1 || !interfacePrivateKey || !interfaceAddress) {
    throw new Error('WireGuard configuration needs one [Interface] with a valid PrivateKey and Address.');
  }
  if (peers.length === 0 || peers.some((peer) => !peer.publicKey || !peer.endpoint || !peer.allowedIps)) {
    throw new Error('Each [Peer] needs a valid PublicKey, Endpoint, and AllowedIPs.');
  }
}
