import { PROVIDER_ICONS } from "@/components/common/provider-icons.generated"

// Brand logos are trademarks of their respective owners; this gallery is a
// reference of the marks bundled for account icons.

const providers = Object.values(PROVIDER_ICONS).sort((a, b) =>
  a.label.localeCompare(b.label)
)

/** The three places a logo actually appears, at the sizes the app uses. */
function Preview({ id }: { id: string }) {
  const provider = PROVIDER_ICONS[id]
  if (!provider) return null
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
          <provider.Component />
        </span>
      ))}
    </div>
  )
}

export function IconsPage() {
  const vectorCount = providers.filter((p) => p.vector).length
  return (
    <div className="page-stack">
      <header>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
          Account logos
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
          Every provider mark bundled with the app — {providers.length} brands,{" "}
          {vectorCount} as crisp vectors, the rest as full-colour images.
          Accounts pick these in the logo picker, and an account whose name
          matches a brand shows its mark automatically.
        </p>
      </header>

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {providers.map((provider) => (
          <li
            key={provider.id}
            className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs"
          >
            <Preview id={provider.id} />
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-base font-medium">
                <span className="truncate">{provider.label}</span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    provider.vector
                      ? "bg-income/10 text-income"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {provider.vector ? "vector" : "image"}
                </span>
              </p>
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
        Brands without a usable public mark yet are listed in{" "}
        <code className="text-foreground/80">scripts/provider-icons.json</code>{" "}
        — adding artwork is one script run, then it ships with the app.{" "}
        <a href="/dashboard" className="text-primary hover:underline">
          Back to the app
        </a>
      </p>
    </div>
  )
}
