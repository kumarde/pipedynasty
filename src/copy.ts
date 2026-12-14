/**
 * Every piece of text a user sees: page text, buttons, flash messages, confirm dialogs and emails.
 * Edit wording here; the code only decides *when* to show it.
 *
 * Entries are plain strings, or small functions when they need to fill in a value (a name, a link…).
 */

const SITE = 'Secret Santa'

export const copy = {
  site: {
    name: SITE,
    nav: `🎁 ${SITE}`,
    pageTitle: (title: string) => `${title} · ${SITE}`,
    misconfigured: 'This site is misconfigured. Contact Deepak.',
  },

  /** Each email is a subject plus a plain-text body. */
  emails: {
    signInCode: ({ code, minutes }: { code: string; minutes: number }) => ({
      subject: `Your ${SITE} code: ${code}`,
      text: `Your sign-in code is ${code}. It expires in ${minutes} minutes.\n\n`
        + `If you didn't ask for this, please redirect your concerns to Pipe Dynasty legal enforcement officer, Sagar.`,
    }),
    youreIn: ({ name, event, link }: { name: string; event: string; link: string }) => ({
      subject: `🎁 You're in the ${event} ${SITE}`,
      text: `Hi ${name}!\n\nYou're in the ${event} ${SITE}. Add your wishlist here:\n${link}\n\n`
        + `You will get another email when matches are drawn!`,
    }),
    matchesDrawn: ({ name, event, link }: { name: string; event: string; link: string }) => ({
      subject: `🎁 ${SITE} matches are drawn (${event})`,
      text: `Hi ${name}!\n\nMatches for ${event} are drawn! See your match:\n${link}`,
    }),
    wishlistUpdated: ({ event, link }: { event: string; link: string }) => ({
      subject: `🎁 Your match updated their wishlist (${event})`,
      text: `Your ${SITE} match just updated their wishlist! Take a look:\n${link}`,
    }),
  },

  signIn: {
    title: 'Sign in',
    intro: "Enter your email and we'll send you a one-time code.",
    emailLabel: 'Your email',
    emailPlaceholder: 'you@example.com',
    sendCodeButton: 'Email me a code',

    verifyTitle: 'Check your email',
    verifyIntro: (email: string) => `We sent a 6-digit code to ${email}. It may take a minute, and it might land in spam.`,
    verifyButton: 'Sign in',

    invalidEmail: "That doesn't look like an email address.",
    codeAlreadySent: 'A code was just sent. Wait a minute before asking for another.',
    emailFailed: "Sorry, we couldn't send the email. Try again in a minute.",
    wrongCode: 'That code is wrong or expired. Try again, or request a new one.',
  },

  home: {
    title: 'Your events',
    noEvents: "You're not in any events yet. Ask Deepak for a join link!",
    adminLink: 'Admin dashboard →',
    signOut: (email: string) => `Sign out (${email})`,
  },

  join: {
    badLinkTitle: 'Link not found',
    badLink: "This join link isn't valid. Ask Deepak for a new one.",
    closed: 'Matches have already been drawn, so joining is closed. Ask the organizer to add you.',
    title: (event: string) => `Join ${event}`,
    verifyFirst: 'First, verify your email.',
    nameLabel: 'Your name (as your Santa will see it)',
    button: 'Join',
    joined: "You're in! Add a wishlist so your Santa knows what to get you.",
  },

  event: {
    notMemberTitle: 'Not found',
    notMember: "You're not part of this event.",
    matchHeading: 'Your match',
    buyingFor: "You're buying for:",
    notDrawnYet: "Matches haven't been drawn yet. You will get email when they are.",
    wishlistHeading: 'Your wishlist',
    wishlistPlaceholder: 'One item per line',
    emptyWishlist: 'No wishlist yet.',
    saveWishlistButton: 'Save wishlist',
    wishlistSaved: 'Wishlist saved.',
  },

  admin: {
    notAllowedTitle: 'Not allowed',
    notAllowed: (email: string) => `${email} isn't an admin.`,
    backToEvents: '← All events',
    removeButton: 'Remove',

    dashboard: {
      title: 'Admin',
      eventColumn: 'Event',
      peopleColumn: 'People',
      drawnColumn: 'Drawn',
      drawnMark: '✓',
      newEventPlaceholder: 'New event name, e.g. Friends 2026',
      createButton: 'Create',
      manageAdmins: 'Manage admins',
      eventDeleted: 'Event deleted.',
    },

    event: {
      joinLink: 'Join link:',
      status: 'Status:',
      drawn: 'Matches drawn ✓',
      notDrawn: 'Not drawn yet',
      peopleCount: (n: number) => `${n} people`,

      participantsHeading: 'Participants',
      hasWishlist: '📝 wishlist',
      namePlaceholder: 'Name',
      emailPlaceholder: 'Email',
      addButton: 'Add',
      needNameAndEmail: 'Need a name and a valid email.',
      alreadyInEvent: 'Someone with that email is already in this event.',
      confirmRosterChange: 'Changing the roster clears the current draw. Continue?',

      exclusionsHeading: 'Exclusions (these pairs never draw each other)',
      addExclusionButton: 'Add exclusion',
      pickTwoDifferent: 'Pick two different people.',

      actionsHeading: 'Actions',
      drawButton: 'Draw matches',
      redrawButton: 'Redraw matches',
      confirmRedraw: 'Redraw? Everyone gets a new match.',
      drawSucceeded: 'Matches drawn! Use "Email everyone" to let people know.',
      notifyDrawnButton: 'Email everyone: matches are drawn',
      notifyJoinedButton: "Email everyone: you're in",
      confirmNotify: (n: number) => `Email all ${n} participants?`,
      emailsSent: (sent: number, failed: number) =>
        `Sent ${sent} emails${failed ? `, ${failed} failed (see logs)` : ''}.`,
      deleteButton: 'Delete event',
      confirmDelete: 'Delete this event and everything in it?',
    },

    admins: {
      title: 'Admins',
      emailPlaceholder: 'Their email',
      addButton: 'Add admin',
    },
  },

  /** Shown to the admin when a draw can't be made. */
  draw: {
    tooFewPeople: (min: number) => `Need at least ${min} participants to draw.`,
    impossible: "Couldn't find a valid draw. The exclusions are probably too strict.",
  },
}

export type Email = { subject: string; text: string }
