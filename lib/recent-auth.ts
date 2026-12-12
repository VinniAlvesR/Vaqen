export const recentAuthenticationMs = 10 * 60 * 1000

export function hasRecentAuthentication(createdAt: Date | string, now = Date.now()) {
  const age = now - new Date(createdAt).getTime()
  return age >= 0 && age < recentAuthenticationMs
}
