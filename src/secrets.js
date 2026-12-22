const PUBLIC_BY_DESIGN = /ANON|PUBLISHABLE|PUBLIC_KEY|SITE_?KEY|CLIENT_ID|MEASUREMENT|_PK$|VAPID_PUBLIC|FIREBASE_API_KEY|MAPS?_|MAPBOX|POSTHOG|ALGOLIA_SEARCH|SEARCH_KEY|SENTRY_DSN|WRITE_KEY/
const SECRET_NAME = /SECRET|SERVICE_ROLE|PRIVATE|PASSWORD|PASSWD|_SK$|DATABASE_URL|CONNECTION_STRING|ACCESS_KEY|(OPENAI|ANTHROPIC|GEMINI|GROQ|MISTRAL|REPLICATE|RESEND|SENDGRID|TWILIO|STRIPE|GITHUB|LOVABLE)\w*_(KEY|TOKEN)/

/** Kinds of key that must stay on a server, recognised by how they look. @type {[RegExp, string][]} */
const LOOKS = [
  [/^sk_(live|test)_/, 'a Stripe secret key'], [/^rk_(live|test)_/, 'a Stripe restricted key'], [/^whsec_/, 'a webhook secret'],
  [/^sk-ant-/, 'an Anthropic key'], [/^sk-(proj-)?[\w-]{20,}/, 'an OpenAI key'], [/^sb_secret_/, 'a Supabase secret key'],
  [/^re_[A-Za-z0-9]{8,}_/, 'a Resend key'], [/^(ghp|gho|ghs|github_pat)_/, 'a GitHub token'], [/^AKIA[A-Z0-9]{12,}/, 'an AWS key'], [/^xox[bp]-/, 'a Slack token'],
  [/^SG\./, 'a SendGrid key'], [/^postgres(ql)?:\/\/[^:]+:[^@]+@/, 'a database address with its password'], [/-----BEGIN [A-Z ]*PRIVATE KEY/, 'a private key'],
]

/** Why this should not be public, or null. The value itself is never returned. @param {string} name @param {string | undefined} value @returns {string | null} */
export function secret(name, value) {
  if (value) {
    for (const [pattern, what] of LOOKS) if (pattern.test(value)) return `its value looks like ${what}`
    const role = jwtRole(value)
    if (role === 'service_role') return 'its value is a Supabase service_role key, which skips every policy'
    if (role) return null
  }
  return SECRET_NAME.test(name) && !PUBLIC_BY_DESIGN.test(name) ? 'its name says it is a secret' : null
}

/** @param {string} value */
function jwtRole(value) {
  const payload = /^eyJ[\w-]+\.([\w-]+)\.[\w-]+$/.exec(value)?.[1]
  if (!payload) return null
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString()).role ?? null
  } catch {
    return null
  }
}
