"use server";

import { signIn, signOut } from "@/lib/auth";

export async function signInWithGoogle() {
  await signIn("google", { redirectTo: "/sites" });
}

export async function signOutUser() {
  await signOut({ redirectTo: "/" });
}
