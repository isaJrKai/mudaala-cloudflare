const PRIVILEGED_MUTATION_PREFIXES = [
  '/api/admin',
  '/api/settings/postgres',
  '/api/appeals',
]

/**
 * Privileged browser mutations must carry an explicit Origin header.
 * The proxy still verifies that Origin belongs to the current deployment or
 * an exact explicitly trusted preview host. This does not replace auth checks.
 */
export function requiresExplicitOriginForMutation(pathname: string): boolean {
  return PRIVILEGED_MUTATION_PREFIXES.some((prefix) =>
    pathname === prefix || pathname.startsWith(prefix + '/'),
  )
}
