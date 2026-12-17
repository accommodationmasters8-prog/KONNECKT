import { cache } from 'react';
import { getServerClient } from '@/lib/supabase/server';
import type { StaffUser } from '@/components/staff/StaffShell';
import type { StaffRole } from '@/lib/supabase/types';

export interface StaffSession {
  /** Role the console renders for. Defaults to `hq` when nobody is signed in,
   *  because with no session there is nothing scoped to hide — every figure
   *  shown in that state comes from the committed public register. */
  role: StaffRole;
  user: StaffUser | null;
  /** What the top bar says the figures are scoped to. */
  scopeLabel: string;
  signedIn: boolean;
  /** konekt.staff_users.id, for writes that record an actor. */
  staffId: string | null;
  /** The zone this account owns, if it owns one. Never a filter — row level
   *  security already decided what can be read. It is here so a screen can
   *  put a zone manager straight into their own zone instead of asking them
   *  which one they are. */
  zone: string | null;
  /** Likewise the branch, for an account scoped to one. */
  branchId: string | null;
  /**
   * Why there is no session, when there is none.
   *
   * `anonymous` is the ordinary case: nobody has signed in, so the console
   * offers sign-in and shows the public register. The other three are not
   * ordinary, and used to be indistinguishable from it — which is how
   * somebody whose password was accepted ends up being told to sign in, over
   * and over, with nothing on the screen admitting that anything is wrong.
   *
   * - `not-staff`: the credentials are good and Supabase issued a session,
   *   but no active row in `konekt.staff_users` belongs to this account. It
   *   was never provisioned, or it was deactivated, or the code it was
   *   redeemed with has been revoked.
   * - `unreachable`: the profile lookup itself failed — the project is
   *   paused, the keys no longer match, the schema is not exposed, or
   *   `my_staff_profile()` is missing its grant. Nothing about this is the
   *   user's fault and nothing they type will fix it.
   * - `no-project`: this deployment has no Supabase credentials at all.
   */
  reason?: 'anonymous' | 'not-staff' | 'unreachable' | 'no-project';
  /** What went wrong, for the person who has to fix it. Never shown as-is. */
  fault?: string;
}

/**
 * Nobody is signed in.
 *
 * The role is `branch` — the least any account has — and not `hq`. Nothing
 * here is a security boundary: every page checks `signedIn` before it fetches,
 * and the row policies would return nothing to an anonymous caller in any
 * case. But the rail is drawn from the role, so an `hq` default meant a
 * stranger who opened /staff was shown Access, Settings, Activity and Import
 * by name. That tells them the shape of the administration surface for no
 * reason at all, and on a bank's console the default should be the smallest
 * thing that works, not the largest.
 */
function notSignedIn(
  reason: StaffSession['reason'] = 'anonymous',
  fault?: string,
): StaffSession {
  return {
    role: 'branch',
    user: null,
    scopeLabel:
      reason === 'anonymous'
        ? 'Not signed in — showing register figures only'
        : reason === 'not-staff'
          ? 'Signed in, but this account has no access yet'
          : 'The database cannot be reached',
    signedIn: false,
    staffId: null,
    zone: null,
    branchId: null,
    reason,
    fault,
  };
}

/**
 * Who is using the console, resolved once per request — and now actually once.
 *
 * The role comes from `konekt.staff_users`, read under the user's own session,
 * so a forged cookie cannot promote anyone: the row is only visible if RLS
 * says it is. What this returns decides what the console *shows*; what it can
 * *read* is decided in the database, on every query, by the policies in
 * migration 0006.
 *
 * With no project configured or nobody signed in it returns the not-signed-in
 * session rather than throwing, so the console still renders the public
 * register instead of a 500.
 */
export const getStaffSession = cache(async (): Promise<StaffSession> => {
  const supabase = await getServerClient();
  if (!supabase) return notSignedIn('no-project');

  /* One round trip, not two.
   *
   * This used to call `auth.getUser()` — a request to the auth server — and
   * then query `staff_users` with the id it came back with. Two network hops,
   * one after the other, before a page could start fetching anything it was
   * actually for.
   *
   * `my_staff_profile()` resolves the row from `auth.uid()` inside the
   * database, which reads it from the JWT the database has already verified
   * on this connection. So the identity is still checked against a signature
   * rather than trusted from a cookie — it is checked in the one place that
   * was always going to check it, instead of in two places in series. A
   * forged cookie fails the database's own verification and returns nothing.
   */
  /* The error is kept, not dropped.
   *
   * This used to be `const { data } = ...`, so a lookup that failed outright
   * was indistinguishable from one that correctly found nobody — and every
   * backend fault in the system, a paused project and a rotated key included,
   * came out of here as "not signed in". Somebody whose password had just
   * been accepted was sent back to the sign-in screen with no explanation and
   * no entry in any log, which is unfixable from the outside: it looks exactly
   * like a wrong password. */
  const { data, error } = await supabase.rpc('my_staff_profile' as never);

  if (error) {
    /* PGRST202 is "no such function" — the migration has not been applied to
       this project, or `authenticated` lost EXECUTE on it. Everything else is
       the project being unreachable or refusing the key. Either way it is an
       operational fault, not a credential one. */
    console.error('[konekt] staff profile lookup failed', {
      code: error.code,
      message: error.message,
      hint: error.hint,
    });
    return notSignedIn('unreachable', `${error.code ?? 'error'}: ${error.message}`);
  }

  const staff = (Array.isArray(data) ? data[0] : data) as {
    id: string;
    role: StaffRole;
    full_name: string | null;
    email: string | null;
    zone_code: string | null;
    branch_id: string | null;
  } | null | undefined;

  if (!staff?.id) {
    /* Nobody came back. Now — and only now — it is worth a second round trip
       to find out which of the two reasons it was, because they need opposite
       things from the person reading the screen.
     *
     * `auth.getUser()` is the hop that was deliberately taken out of the happy
     * path for speed. It stays out of it: a request that resolves a profile
     * never reaches this branch. Only the broken case pays for its own
     * diagnosis, which is the right way round. */
    const { data: who } = await supabase.auth.getUser();

    if (who?.user) {
      console.warn('[konekt] authenticated but not staff', {
        authUserId: who.user.id,
        email: who.user.email,
      });
      return notSignedIn(
        'not-staff',
        `auth user ${who.user.id} (${who.user.email ?? 'no email'}) has no active row in konekt.staff_users`,
      );
    }

    return notSignedIn('anonymous');
  }

  // Stamp when this account was last using the console.
  //
  // Not awaited: the answer is never read on this request, and making every
  // page render wait on a write nobody is looking at is the wrong trade. The
  // function throttles itself to one write per fifteen minutes in the
  // statement, so a burst of navigation is a single update.
  void supabase.rpc('touch_last_seen' as never).then(
    () => undefined,
    () => undefined,
  );

  return {
    role: staff.role,
    staffId: staff.id,
    signedIn: true,
    zone: staff.zone_code ?? null,
    branchId: staff.branch_id ?? null,
    user: {
      name: staff.full_name || staff.email || 'Staff user',
      email: staff.email ?? undefined,
    },
    scopeLabel:
      staff.role === 'hq'
        ? 'National — every zone'
        : staff.zone_code
          ? `${staff.zone_code.replace(/_/g, ' ')} zone`
          : 'Branch scope',
  };
});

/**
 * What to put on a panel when there is no session.
 *
 * Every screen in the console had its own one-liner for this — "Nothing is
 * visible until you sign in", "Sign in to see the stations your role can
 * reach" — and all of them assume the reader has not signed in. For the two
 * cases where they have, that is the wrong thing to say, and saying it is how
 * an operational fault gets read as a forgotten password and goes unreported
 * for a day.
 */
export function signedOutNotice(session: StaffSession): {
  title: string;
  body: string;
} {
  switch (session.reason) {
    case 'not-staff':
      return {
        title: 'Signed in, but without access',
        body: 'Your password was accepted. What is missing is the account: this sign-in has not been granted a role, or the access it had has been withdrawn. HQ can issue an access code or re-activate it — signing in again will not change anything.',
      };
    case 'unreachable':
    case 'no-project':
      return {
        title: 'The database is not answering',
        body: 'The console is running but cannot reach the database behind it, so nobody can sign in. Most often the project has been paused after a spell of inactivity, or its keys were changed without the deployment being updated. This needs whoever administers the deployment, not another sign-in attempt.',
      };
    default:
      return {
        title: 'Sign in',
        body: 'Nothing is visible until you sign in.',
      };
  }
}
