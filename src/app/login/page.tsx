import { redirect } from "next/navigation";
import { getCurrentUser, hasAnyUser } from "@/lib/auth";
import { LoginClient } from "@/components/LoginClient";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (!hasAnyUser()) {
    redirect("/setup");
  }
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }
  return <LoginClient />;
}
