import { redirect } from "next/navigation";
import { getCurrentUser, hasAnyUser } from "./auth";
import type { PublicUser } from "./types";

export async function requirePageUser(): Promise<PublicUser> {
  if (!hasAnyUser()) {
    redirect("/setup");
  }
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}

export async function requirePageAdmin(): Promise<PublicUser> {
  const user = await requirePageUser();
  if (user.role !== "admin") {
    redirect("/");
  }
  return user;
}
