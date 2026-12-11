"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { signIn, signOut } from "next-auth/react";

// Session state for the client: mirrors next-auth/react's useSession but on
// the app's shared TanStack Query cache so every view sees sign-in/out at
// once and all per-user queries invalidate together.
export type SessionUser = {
  id: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
};

export function useSessionUser() {
  const { data, isLoading } = useQuery({
    queryKey: ["session"],
    queryFn: async (): Promise<SessionUser | null> => {
      const r = await fetch("/api/auth/session");
      if (!r.ok) return null;
      const j = (await r.json()) as { user?: SessionUser };
      return j.user?.id ? (j.user as SessionUser) : null;
    },
    staleTime: 60_000,
    retry: 1,
  });
  return { user: data ?? null, isLoading };
}

export function useSignOut() {
  const qc = useQueryClient();
  return async () => {
    await signOut({ redirect: false });
    // Set the session query to null BEFORE clearing the cache: queryClient
    // cache.clear() removes queries without notifying their observers, so
    // the UI would keep showing the signed-in shell until an unrelated
    // re-render happens. Writing null updates the live observer at once and
    // the app switches to the sign-in screen immediately; the clear() then
    // drops every other per-user query.
    qc.setQueryData(["session"], null);
    // per-user data must never leak to the next visitor
    qc.clear();
  };
}

export { signIn as authSignIn };
