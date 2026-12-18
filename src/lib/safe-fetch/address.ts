/**
 * Which addresses the server may open on behalf of a person (a link they pasted). Only public unicast
 * addresses pass: the app runs next to its database and the deployment panel, so anything internal,
 * local or special-purpose is refused. Pure, no DNS.
 */
import { BlockList, isIPv4, isIPv6 } from "node:net";

/** IPv4 ranges that are not public unicast (RFC 6890 and its updates). */
const blockedIpv4: readonly [string, number][] = [
  ["0.0.0.0", 8], // "this network", 0.0.0.0
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata (169.254.169.254)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.31.196.0", 24], // AS112
  ["192.52.193.0", 24], // AMT
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["192.175.48.0", 24], // AS112
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast 255.255.255.255
];

/**
 * IPv6: only global unicast (2000::/3) can be public; inside it, these are not. Everything outside
 * 2000::/3 is refused: `::`, `::1`, ULA fc00::/7, link-local fe80::/10, multicast ff00::/8, NAT64
 * 64:ff9b::/96 and 64:ff9b:1::/48, discard 100::/64. IPv4-mapped, -compatible and -translated
 * addresses are judged by the IPv4 address inside them.
 */
const blockedIpv6: readonly [string, number][] = [
  ["2001::", 23], // IETF protocol assignments: Teredo 2001::/32, ORCHID, benchmarking 2001:2::/48
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4: carries an arbitrary IPv4 address
  ["3fff::", 20], // documentation (RFC 9637)
];

const ipv4Blocks = new BlockList();
for (const [network, prefix] of blockedIpv4) ipv4Blocks.addSubnet(network, prefix, "ipv4");
const ipv6Blocks = new BlockList();
for (const [network, prefix] of blockedIpv6) ipv6Blocks.addSubnet(network, prefix, "ipv6");
const globalUnicast = new BlockList();
globalUnicast.addSubnet("2000::", 3, "ipv6");

/** The eight 16-bit groups of an IPv6 address (with an IPv4 tail already allowed), or `null`. */
function ipv6Groups(address: string): number[] | null {
  if (!isIPv6(address) || address.includes("%")) return null;
  let text = address.toLowerCase();
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted) {
    const parts = dotted[1].split(".").map(Number);
    text = `${text.slice(0, -dotted[1].length)}${((parts[0] << 8) | parts[1]).toString(16)}:${((parts[2] << 8) | parts[3]).toString(16)}`;
  }
  const [head, tail] = text.includes("::") ? text.split("::") : [text, null];
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? tail.split(":") : [];
  const missing = 8 - headGroups.length - tailGroups.length;
  const groups = tail === null ? headGroups : [...headGroups, ...Array<string>(missing).fill("0"), ...tailGroups];
  return groups.length === 8 ? groups.map((group) => Number.parseInt(group, 16)) : null;
}

/** The IPv4 address inside `::ffff:a.b.c.d` (mapped), `::a.b.c.d` (compatible) or `::ffff:0:a.b.c.d` (translated). */
export function embeddedIpv4(address: string): string | null {
  const groups = ipv6Groups(address);
  if (!groups) return null;
  const [a, b, c, d, e, f, g, h] = groups;
  const zeroPrefix = a === 0 && b === 0 && c === 0 && d === 0;
  const mapped = zeroPrefix && e === 0 && f === 0xffff;
  const compatible = zeroPrefix && e === 0 && f === 0;
  const translated = zeroPrefix && e === 0xffff && f === 0;
  if (!mapped && !compatible && !translated) return null;
  return [g >> 8, g & 0xff, h >> 8, h & 0xff].join(".");
}

/** Strips the brackets of an IPv6 literal as `URL.hostname` gives it (`[::1]`). */
export function unbracket(hostname: string) {
  return hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
}

/** `true` only for a public unicast IPv4 or IPv6 address; anything else (also a host name) is `false`. */
export function isPublicAddress(raw: string): boolean {
  const address = unbracket(raw.trim());
  if (isIPv4(address)) return !ipv4Blocks.check(address, "ipv4");
  if (!isIPv6(address) || address.includes("%")) return false;
  const inner = embeddedIpv4(address);
  if (inner !== null) return isPublicAddress(inner);
  return globalUnicast.check(address, "ipv6") && !ipv6Blocks.check(address, "ipv6");
}
