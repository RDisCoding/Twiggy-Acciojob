import { LoginForm } from "@/components/auth-forms";
import { Logo } from "@/components/brand";

export default function LoginPage() {
  return (
    <main className="bg-glow flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="animate-rise w-full max-w-md">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <LoginForm />
      </div>
    </main>
  );
}
