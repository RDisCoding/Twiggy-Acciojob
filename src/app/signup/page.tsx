import { SignupForm } from "@/components/auth-forms";
import { Logo } from "@/components/brand";

export default function SignupPage() {
  return (
    <main className="bg-glow flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="animate-rise w-full max-w-xl">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <SignupForm />
      </div>
    </main>
  );
}
