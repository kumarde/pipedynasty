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
      text: `Hi ${name}!\n\nYou're in the ${event} ${SITE}. Add your wishlist and mailing address here:\n${link}\n\n`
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
    joined: "You're in! Add a wishlist and your mailing address so your Santa knows what to get you and where to send it.",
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

    shipTo: 'Ship to:',
    matchNoAddress: "They haven't added a mailing address yet.",
  },

  /** The participant's own address form, and its validation messages. */
  address: {
    heading: 'Your mailing address',
    privacyNote: 'Only your Santa and the organizers can see this. Clear every field to remove it.',
    labels: {
      line1: 'Street address',
      line2: 'Apartment, suite, etc. (optional)',
      city: 'City',
      region: 'State / province',
      postal: 'ZIP / postal code',
      country: 'Country',
    },
    defaultCountry: 'United States',
    saveButton: 'Save address',
    saved: 'Address saved.',
    removed: 'Address removed.',
    errors: {
      tooLong: (field: string, max: number) => `${field} must be at most ${max} characters.`,
      line1Required: 'Enter a street address.',
      line1Invalid: "That street address doesn't look right.",
      cityRequired: 'Enter a city.',
      cityInvalid: "That city doesn't look right.",
      countryRequired: 'Enter a country.',
      usState: 'Enter a 2-letter US state code, e.g. CA or NY.',
      usZip: 'Enter a 5-digit ZIP code (or ZIP+4, e.g. 12345-6789).',
      postalInvalid: 'Postal codes can only have letters, numbers, spaces and dashes.',
    },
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
      noAddress: 'No address',
      editAddress: 'Edit address',
      addAddress: 'Add address',
      namePlaceholder: 'Name',
      emailPlaceholder: 'Email',
      addButton: 'Add',
      needNameAndEmail: 'Need a name and a valid email.',
      alreadyInEvent: 'Someone with that email is already in this event.',
      confirmRosterChange: 'Changing the roster clears the current draw. Continue?',

      exclusionsHeading: 'Exclusions (→ one way, ↔ both ways)',
      exclusionKindLabel: 'Exclusion type',
      exclusionOneWay: "→ can't give to",
      exclusionTwoWay: "↔ can't give to or get from",
      exclusionAlreadySet: 'Those two already have an exclusion that covers this.',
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

    /** An admin editing a participant's mailing address. */
    address: {
      title: (name: string) => `${name}'s mailing address`,
      note: 'Clear every field to remove the address.',
      back: '← Back to event',
      saved: (name: string) => `Saved ${name}'s address.`,
      removed: (name: string) => `Removed ${name}'s address.`,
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
