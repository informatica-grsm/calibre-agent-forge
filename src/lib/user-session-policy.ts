/** Absolute lifetime for browser sign-ins, independent of MCP token settings. */
export function sessionLifetimeSeconds(hours: string | undefined): number {
  if (hours === undefined) return 8 * 3600;
  if (!/^[1-9]\d*$/.test(hours) || Number(hours) > 8760) {
    throw new Error("USER_SESSION_HOURS debe ser un entero entre 1 y 8760");
  }
  return Number(hours) * 3600;
}

export function isActiveSession(expiresAt: Date, now = new Date()) {
  return expiresAt.getTime() > now.getTime();
}

export function canRevokeSession(userId: string, currentId: string, target: { userId: string; id: string }) {
  return target.userId === userId && target.id !== currentId;
}
