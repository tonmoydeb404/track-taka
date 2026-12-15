import { PROVIDERS } from "@/components/common/provider-match"

// Brand logos are trademarks of their respective owners; this gallery is a
// reference of the marks bundled for account icons (files live in
// public/accounts/).

const providers = [...PROVIDERS].sort((a, b) => a.label.localeCompare(b.label))

/** The three places a logo actually appears, at the sizes the app uses. */
function Preview({ file }: { file: string }) {
  const sizes = [
    { className: "size-9 rounded-lg border p-1", note: "lists" },
    { className: "size-7 rounded-full border p-0.5", note: "hero chips" },
    { className: "size-16 rounded-xl border p-1.5", note: "picker" },
  ]
  return (
    <div className="flex items-end gap-2">
      {sizes.map((s) => (
        <span
          key={s.note}
          title={s.note}
          className={`inline-flex items-center justify-center bg-background ${s.className}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- tiny bundled brand mark */}
          <img src={file} alt="" className="h-full w-full object-contain" />
        </span>
      ))}
    </div>
  )
}

export function IconsPage() {
  return (
    <div className="page-stack">
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Account logos
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
          Every official provider mark bundled with the app — {providers.length}{" "}
          brands. Accounts pick these in the logo picker, and an account whose
          name matches a brand shows its mark automatically. To add one: drop
          the file in{" "}
          <code className="text-foreground/80">public/accounts/</code> and add
          an entry in{" "}
          <code className="text-foreground/80">provider-match.ts</code>.
        </p>
      </header>

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {providers.map((provider) => (
          <li
            key={provider.id}
            className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs"
          >
            <Preview file={provider.file} />
            <div className="min-w-0">
              <p className="truncate text-base font-medium">{provider.label}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                id: <code className="text-foreground/80">{provider.id}</code>
                {provider.aliases.length > 0 ? (
                  <>
                    {" · also matches: "}
                    {provider.aliases.join(", ")}
                  </>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <p className="text-sm text-muted-foreground">
        <a href="/dashboard" className="text-primary hover:underline">
          Back to the app
        </a>
      </p>
    </div>
  )
}
