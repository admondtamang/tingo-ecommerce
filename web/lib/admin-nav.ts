/** The address the admin's sidebar selects a row by. One vendor's page, opened from the platform, belongs to the list it came from. */
export function navPath(pathname: string) {
  const path = pathname.replace(/^\/admin\/platform\/v\/[^/]+/, "/admin/platform");
  // Members belong to the vendor's organization. The platform's own "Members" is every account.
  return path === "/admin/platform/members" ? "/admin/platform/orgs" : path;
}
