// Copy and sample data for the landing page. Amounts are integer paisa, like
// everywhere else in the app, so the ledger demo can reuse the money helpers.
// Facts here are verifiable from the code: nothing is invented.

export const GITHUB_URL = "https://github.com/tonmoydeb404/track-taka"

export const NAV_ITEMS = [
  { label: "Open the app", href: "/dashboard" },
  { label: "What's new", href: "/whats-new" },
  { label: "GitHub", href: GITHUB_URL, external: true },
  { label: "Privacy policy", href: "/privacy" },
  { label: "Terms", href: "/terms" },
] as const

export const HERO = {
  headlineA: "Track every taka.",
  headlineB: "Your data stays yours.",
  sub: "A free expense tracker for cash, bKash, Nagad and bank. Record a purchase in a few seconds, keep everything on your phone, and turn on optional Google sync whenever you want a backup.",
  cta: "Open the app",
  proof: ["Open source", "Works offline", "Optional cloud sync"],
} as const

export const PROBLEM = {
  heading: "The month disappears one small payment at a time.",
  problem:
    "Rickshaw fare, a recharge, lunch, a bKash send. None of it feels worth writing down, and by the twentieth nobody can say where the month went. Most apps that promise to help want a login, a subscription and a copy of your spending.",
  solution:
    "Track Taka is a notebook on your phone. Open it, write the amount, pick a category, done. It works with no login, keeps everything on your phone, and still gives you budgets, balances and a clear view of the month. Optional Google sync adds a private cloud backup.",
} as const

export const TAGLINE = ["Every taka written down.", "Yours alone."]

export const BENEFITS = [
  {
    icon: "calculator",
    title: "Done in seconds",
    body: "Type the amount, tap a category, saved. The amount field does arithmetic, so a shared dinner is 1500/3 and a split fare is 40+40.",
  },
  {
    icon: "wallet",
    title: "Your accounts, kept apart",
    body: "Cash, bKash, Nagad and bank each keep their own balance. Moving money between them is a transfer and never counts as spending.",
  },
  {
    icon: "chart",
    title: "The month at a glance",
    body: "Set a limit per category and watch it fill. When you go over, the bar keeps going so you can see by how much.",
  },
  {
    icon: "lock",
    title: "Private by default",
    body: "Entries are stored in your browser, not sold to anyone. Optional Google sync keeps a private cloud copy that only your account can read. Export a JSON backup whenever you want.",
  },
] as const

export const STEPS = [
  {
    title: "Add an account",
    body: "Cash, bKash, Nagad or your bank, with the balance it has right now. Add as many as you use.",
  },
  {
    title: "Record what you spend",
    body: "Amount, category, done. Edit or delete anything later. Sums are allowed for split costs.",
  },
  {
    title: "Check the month",
    body: "Balances, budgets and category totals update from what you recorded. Everything is instant.",
  },
] as const

export interface LedgerEntry {
  time: string
  description: string
  /** Shown faintly before the amount when the entry was typed as a sum. */
  expression?: string
  /** Integer paisa. */
  amount: number
}

export const LEDGER_ENTRIES: LedgerEntry[] = [
  {
    time: "8:40",
    description: "Rickshaw, 2 trips",
    expression: "40+40",
    amount: 8000,
  },
  { time: "1:15", description: "Lunch at the mess", amount: 12500 },
  { time: "3:05", description: "Mobile recharge", amount: 9900 },
  {
    time: "7:30",
    description: "Groceries",
    expression: "650+185",
    amount: 83500,
  },
]

export interface Faq {
  question: string
  answer: string
}

export const FAQS: Faq[] = [
  {
    question: "Is it free?",
    answer:
      "Yes. Track Taka is open source, with no ads and no subscription. An account is optional.",
  },
  {
    question: "Do I need to sign up?",
    answer:
      "No. Open the app, add an account such as cash or bKash, and record your first expense. That is the whole setup. Optional Google sign-in can be turned on later for backup and sync.",
  },
  {
    question: "Where is my data stored?",
    answer:
      "On your device, in your browser's storage. If you turn on optional cloud sync, a copy is also stored in your Google account's private space in the cloud, readable only by you. You can export everything as one JSON file from Settings.",
  },
  {
    question: "What if I lose or change my phone?",
    answer:
      "Turn on cloud sync (Settings → Account, sign in with Google) and your records stay backed up. Sign in on the new device and they come right back. You can also export a JSON backup file and import it.",
  },
  {
    question: "What happens if I clear my browser data?",
    answer:
      "Clearing site data for Track Taka deletes your entries, because they live in the browser. Keep a backup file somewhere safe and import it to restore everything.",
  },
  {
    question: "Can I install it like an app?",
    answer:
      "Yes. Add it to your home screen on Android or iPhone and it opens full screen, with its own icon, and keeps working without a connection.",
  },
  {
    question: "Does it work on a computer too?",
    answer:
      "Yes. The same page works in a desktop browser with a wider layout, including a sortable table of transactions.",
  },
  {
    question: "Which accounts can I track?",
    answer:
      "Cash, mobile money such as bKash and Nagad, bank accounts and cards. Moving money between your own accounts is a transfer and is never counted as spending.",
  },
]
