import { AccountIcon } from "@/components/common/account-icon"
import { PROVIDERS } from "@/components/common/provider-match"
import { LandingShell } from "@/views/landing"

// Brand logos are trademarks of their respective owners; this gallery is a
// reference of the marks bundled for account icons (normalized from the
// masters in design/provider-icons).

const providers = [...PROVIDERS].sort((a, b) => a.label.localeCompare(b.label))

/** The three places a logo actually appears, at the sizes the app uses. */
function Preview({ name }: { name: string }) {
  const sizes = [
    { boxSize: 36, className: "rounded-lg border", note: "lists" },
    { boxSize: 28, className: "rounded-full border", note: "hero chips" },
    { boxSize: 64, className: "rounded-xl border", note: "picker" },
  ]
  return (
    <div className="flex items-end gap-2">
      {sizes.map((s) => (
        <AccountIcon
          key={s.note}
          type="bank"
          name={name}
          boxSize={s.boxSize}
          className={s.className}
        />
      ))}
    </div>
  )
}

export function IconsPage() {
  return (
    <LandingShell>
      <section className="app-gutter pt-24 pb-20 lg:pb-24">
        <div className="mx-auto w-full max-w-content">
          <header>
            <h1 className="max-w-[680px] heading-3 text-balance sm:heading-2">
              Account logos
            </h1>
            <p className="mt-4 max-w-[680px] title-2 text-pretty text-muted-foreground">
              Every official provider mark bundled with the app —{" "}
              {providers.length} brands. Accounts pick these in the logo picker,
              and an account whose name matches a brand shows its mark
              automatically. To add one: drop the file in{" "}
              <code className="text-foreground/80">
                design/provider-icons/256/
              </code>
              , add an entry in{" "}
              <code className="text-foreground/80">provider-match.ts</code>, and
              run the normalize script.
            </p>
          </header>

          <ul className="mt-12 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {providers.map((provider) => (
              <li
                key={provider.id}
                className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs"
              >
                <Preview name={provider.label} />
                <div className="min-w-0">
                  <p className="truncate text-base font-medium">
                    {provider.label}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    id:{" "}
                    <code className="text-foreground/80">{provider.id}</code>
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

          <p className="mt-12 text-sm text-muted-foreground">
            <a href="/dashboard" className="text-primary hover:underline">
              Back to the app
            </a>
          </p>
        </div>
      </section>
    </LandingShell>
  )
}
