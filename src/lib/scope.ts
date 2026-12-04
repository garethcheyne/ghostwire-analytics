/**
 * The admin-only "All teams" scope. The team switcher normally stores its choice as the session's
 * active organization; "All teams" isn't an organization, so it's this cookie instead (with no
 * active organization). The cookie only picks which lists the UI asks for: the server layout
 * ignores it for non-admins and the `/api/admin/*` routes it leads to refuse them.
 */
export const SCOPE_COOKIE = 'gwa_scope';
export const ALL_TEAMS_SCOPE = 'all';

/** The `teamId` filter value on admin lists for user-owned (personal) items. */
export const PERSONAL_TEAM_FILTER = 'personal';

/** Browser only. */
export function setAllTeamsScope(enabled: boolean) {
  document.cookie = enabled
    ? `${SCOPE_COOKIE}=${ALL_TEAMS_SCOPE}; path=/; max-age=31536000; samesite=lax`
    : `${SCOPE_COOKIE}=; path=/; max-age=0; samesite=lax`;
}
