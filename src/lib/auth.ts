import NextAuth from "next-auth"
import { PrismaAdapter } from "@auth/prisma-adapter"
import type { Provider } from "next-auth/providers"
import Google from "next-auth/providers/google"
import GitHub from "next-auth/providers/github"
import Credentials from "next-auth/providers/credentials"

import { db } from "@/lib/db"

// Providers enabled by environment credentials; the local demo provider is
// always available so the app is usable without any OAuth credentials.
const providers: Provider[] = []

if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  providers.push(Google)
}
if (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) {
  providers.push(GitHub)
}

// Local demo sign-in: no password, single "Local" account. Creates the user
// row on first sign-in so memorization data is attached to it.
providers.push(
  Credentials({
    id: "local",
    name: "Local",
    credentials: {},
    async authorize() {
      const user = await db.user.upsert({
        where: { email: "local@hifz.app" },
        update: {},
        create: { name: "Local", email: "local@hifz.app", emailVerified: new Date() },
      })
      return { id: user.id, name: user.name, email: user.email, image: user.image }
    },
  })
)

export const providerMap = providers.map((p) => {
  const cfg = typeof p === "function" ? p() : p
  return { id: cfg.id as string, name: (cfg as { name?: string }).name ?? cfg.id }
})

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(db),
  // JWT sessions: required for the Credentials provider, works for OAuth too;
  // the user id is put on the token below and read by API routes.
  session: { strategy: "jwt" },
  providers,
  callbacks: {
    // persist the user id on the token at sign-in
    jwt({ token, user }) {
      if (user) token.uid = user.id
      return token
    },
    session({ session, token }) {
      if (session.user) session.user.id = token.uid as string
      return session
    },
  },
})
