"use client";

import { useState } from "react";
import { LogIn, LogOut, User as UserIcon } from "lucide-react";
import { authSignIn, useSessionUser, useSignOut } from "@/hooks/use-session-user";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Sign-in buttons for the auth providers configured on the server. The list
// is fetched from the API so newly enabled OAuth providers show up without
// any client change.
function ProviderButtons() {
  const [providers, setProviders] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState(false);

  if (providers === null && !error) {
    fetch("/api/auth/providers")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Record<string, { id: string; name: string }>) =>
        setProviders(Object.values(j).map((p) => ({ id: p.id, name: p.name })))
      )
      .catch(() => setError(true));
  }

  return (
    <div className="space-y-2">
      {providers === null && !error && (
        <Button variant="outline" disabled className="w-full">Loading sign-in options…</Button>
      )}
      {error && (
        <p className="text-sm text-muted-foreground">Could not load sign-in options.</p>
      )}
      {providers?.map((p) => (
        <Button key={p.id} variant="outline" className="w-full" onClick={() => authSignIn(p.id)}>
          <LogIn className="size-4" aria-hidden />
          Continue with {p.name}
        </Button>
      ))}
    </div>
  );
}

export function LoginDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Sign in</DialogTitle>
          <DialogDescription>
            Your memorization progress, reviews and streaks are stored per account.
          </DialogDescription>
        </DialogHeader>
        <ProviderButtons />
      </DialogContent>
    </Dialog>
  );
}

// Header account control: avatar + menu when signed in, sign-in button when not.
export default function AccountControl() {
  const { user } = useSessionUser();
  const [open, setOpen] = useState(false);
  const signOutUser = useSignOut();

  if (!user) {
    return (
      <>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          <LogIn className="size-4" aria-hidden />
          <span className="hidden sm:inline">Sign in</span>
        </Button>
        <LoginDialog open={open} onOpenChange={setOpen} />
      </>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="medallion size-8 bg-secondary text-primary"
          aria-label="Account menu"
        >
          {user.image ? (
            <img src={user.image} alt="" className="size-8 rounded-full object-cover" />
          ) : (
            <UserIcon className="size-4" aria-hidden />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel className="font-normal">
          <p className="text-sm font-medium leading-none">{user.name ?? "Signed in"}</p>
          {user.email && <p className="text-xs text-muted-foreground mt-1 truncate">{user.email}</p>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => void signOutUser()}>
          <LogOut className="size-4" aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
