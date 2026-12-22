# env-trace

**Where does each environment variable go?** Finds the ones that are undefined in the browser, and the secrets that aren't.

![env-trace finding a secret in the browser and three variables that are undefined there](assets/demo.svg)

```sh
npx github:waji200/env-trace
```

For Next.js and Vite. Run it in your project. It never prints a value and sends nothing anywhere.

## The bugs it finds

All of these build without a warning.

```tsx
'use client'

process.env.API_URL                     // undefined: the name doesn't start with NEXT_PUBLIC_

const { NEXT_PUBLIC_CDN } = process.env // undefined: Next.js only swaps in process.env.NAME written out in full

process.env[`NEXT_PUBLIC_${name}`]      // undefined, for the same reason

process.env.NEXT_PUBLIC_OPENAI_API_KEY  // works, for every visitor who wants to use your account
```

The file doesn't have to say `"use client"` itself. env-trace follows your imports, so it also catches the helper in `lib/` that a client component uses.

It also lists variables that are read but not set, missing from `.env.example`, or set and never read, and `.env` files with secrets that were committed to git.

## One variable

```sh
npx github:waji200/env-trace DATABASE_URL
```

shows where it's set, every line that reads it, and whether that line runs on the server or in the browser.

## In CI

`--strict` exits with 1 when a variable is undefined in the browser or a secret is public. `--json` prints everything except the values.

## Good to know

- Secrets are recognised by their name (`..._SECRET`, `OPENAI_API_KEY`) and by what the value looks like: Stripe, OpenAI, Anthropic, Resend, GitHub, AWS and a few more, and Supabase keys with the `service_role`. Keys made to be public, like Supabase's `anon` key, are left alone.
- For Next.js, the results for the [test app](test/fixtures/next-app) were compared with the files a real build with Next.js 16 sends to the browser. In a Vite app, everything in `src` counts as browser code.
- Variables that you set in your hosting dashboard can't be seen from here, so "not set" means not in a `.env` file.

Found a secret in the browser? [Hire me on Upwork](https://www.upwork.com/freelancers/~01bb8851350d60c242) to move it out.

MIT © Wajahat Baig
