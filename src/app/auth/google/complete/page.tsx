import { GoogleSignupForm } from '@/components/commerce/google-signup-form'

export default function GoogleSignupPage() {
  return (
    <main className="flex min-h-[70vh] items-center justify-center px-4 py-12">
      <section className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Google account verified</p>
          <h1 className="text-2xl font-semibold tracking-tight">Finish creating your Mudaala account</h1>
          <p className="text-sm leading-6 text-muted-foreground">
            Add the name and phone number for your Mudaala account, then confirm your age and the legal terms.
          </p>
        </div>
        <GoogleSignupForm />
      </section>
    </main>
  )
}
