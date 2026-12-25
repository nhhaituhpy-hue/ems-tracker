import { redirect } from "next/navigation";
import { hasAnyUser } from "@/lib/auth";
import { SetupClient } from "@/components/SetupClient";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (hasAnyUser()) {
    redirect("/login");
  }
  const setupSecretRequired = Boolean(process.env.SETUP_SECRET?.trim());
  return <SetupClient setupSecretRequired={setupSecretRequired} />;
}
