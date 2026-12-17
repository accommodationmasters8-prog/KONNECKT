import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuthAside } from '@/components/staff/AuthAside';
import { SignInForm } from '@/components/staff/SignInForm';
import { getStaffSession } from '@/lib/staff-session';
import { localeParams, resolveLocale } from '@/lib/page';
import styles from './sign-in.module.css';

export function generateStaticParams() {
  return localeParams();
}

export const metadata: Metadata = {
  title: 'Staff sign-in — CRDB Konekt',
  robots: { index: false, follow: false },
};

/**
 * Sign-in.
 *
 * Its own page rather than a modal over the console: a sign-in that is a
 * dialogue cannot be linked to, cannot be bookmarked, and cannot be reached by
 * someone whose session expired on a page that then rendered empty.
 *
 * Two fields and one link. The form had three paragraphs of explanation before
 * it — about access codes, how scope is decided, who to ask — none of which
 * helps the person standing here, who has their credentials in hand and is
 * trying to get past this screen. That context now sits in the panel beside
 * the form, where it is read by someone waiting rather than someone typing.
 */
export default async function StaffSignIn({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await resolveLocale(params);
  const session = await getStaffSession();

  // Already signed in — nobody needs to be asked twice.
  if (session.signedIn) redirect(`/${locale}/staff`);

  /* Two states that are not "please sign in", and used to be shown as it.
   *
   * A person whose password was accepted but who has no active staff row was
   * sent here, saw a sign-in form, signed in again — successfully — and was
   * sent here again. The loop has no exit and the screen never admits that
   * anything is wrong, so it reads as "my password does not work" when the
   * password is fine and the account is the problem. Same for a project that
   * cannot be reached: no passphrase will fix that either, and inviting
   * another attempt wastes the time of someone who should be calling HQ. */
  const blocked =
    session.reason === 'not-staff'
      ? {
          heading: 'Your sign-in worked. Your access has not been set up.',
          body: 'The password was accepted, so the credentials are right. What is missing is the account itself: nobody at HQ has granted this sign-in a role yet, or the access it had has been withdrawn. Signing in again will do the same thing.',
          next: 'Ask HQ to issue you an access code, or to re-activate the account. If you have a code already, set it up first.',
        }
      : session.reason === 'unreachable' || session.reason === 'no-project'
        ? {
            heading: 'The console cannot reach its database.',
            body: 'This is not your password. The application is running but the database behind it is not answering — most often because the project has been paused after a spell of inactivity, or because its keys were changed without the deployment being updated to match.',
            next: 'Nobody can sign in until that is fixed. Tell whoever administers the deployment; it is not something another attempt will clear.',
          }
        : null;

  if (blocked) {
    return (
      <main className={styles.page}>
        <AuthAside
          locale={locale}
          title="Every station CRDB tracks, in one place."
          body="Portfolios, accounts, deposits, channels and loans — recorded station by station, rolled up from branch to zone to HQ."
          points={[
            'Your account decides what you see. Nothing else does.',
            'File daily, weekly or monthly — whatever suits the station.',
            'Take any of it away as a PDF or a spreadsheet.',
          ]}
        />

        <div className={styles.panel}>
          <div className={styles.card}>
            <h1 className={`${styles.title} ${styles.a1}`}>{blocked.heading}</h1>
            <p className={`${styles.lead} ${styles.a1}`}>{blocked.body}</p>
            <p className={`${styles.lead} ${styles.a2}`}>{blocked.next}</p>

            <p className={`${styles.foot} ${styles.a3}`}>
              <Link href={`/${locale}/staff/join`}>Set up an access code</Link>
              {' · '}
              <Link href={`/${locale}/staff/sign-out`}>Sign out and start again</Link>
            </p>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className={styles.page}>
      <AuthAside
        locale={locale}
        title="Every station CRDB tracks, in one place."
        body="Portfolios, accounts, deposits, channels and loans — recorded station by station, rolled up from branch to zone to HQ."
        points={[
          'Your account decides what you see. Nothing else does.',
          'File daily, weekly or monthly — whatever suits the station.',
          'Take any of it away as a PDF or a spreadsheet.',
        ]}
      />

      <div className={styles.panel}>
        <div className={styles.card}>
          <h1 className={`${styles.title} ${styles.a1}`}>Sign in</h1>
          <p className={`${styles.lead} ${styles.a1}`}>
            Use your work email, or the access code HQ issued you.
          </p>

          <div className={styles.a2}>
            <SignInForm locale={locale} />
          </div>

          <p className={`${styles.foot} ${styles.a3}`}>
            <Link href={`/${locale}/staff/join`}>Have a code to set up?</Link>
          </p>
        </div>
      </div>
    </main>
  );
}
