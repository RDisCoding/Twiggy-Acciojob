import { SignupForm } from "@/components/auth-forms";
import { AuthShell } from "@/components/auth-shell";

export default function SignupPage() {
  return (
    <AuthShell wide>
      <SignupForm />
    </AuthShell>
  );
}
