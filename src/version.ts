// Application Version & Deployment Metadata
// Incremented automatically or during release to guarantee cache invalidation
export const APP_VERSION = '2.9.23';
export const APP_BUILD_TIME = '2027-01-01T03:20:00.000Z';

// Helper to determine if server version is strictly newer than client
export function isNewerVersion(serverVer: string, clientVer: string): boolean {
  if (!serverVer || !clientVer) return false;
  if (serverVer === clientVer) return false;

  const parseParts = (v: string) =>
    v.replace(/[^0-9.]/g, '').split('.').map((n) => parseInt(n, 10) || 0);

  const serverParts = parseParts(serverVer);
  const clientParts = parseParts(clientVer);

  const maxLen = Math.max(serverParts.length, clientParts.length);
  for (let i = 0; i < maxLen; i++) {
    const s = serverParts[i] || 0;
    const c = clientParts[i] || 0;
    if (s > c) return true;
    if (s < c) return false;
  }

  // If numeric parts are equal, string mismatch means different build
  return serverVer !== clientVer;
}
