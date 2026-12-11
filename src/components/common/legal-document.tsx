import type { ReactNode } from "react"

import { LandingShell } from "@/views/landing"

interface LegalDocumentProps {
  title: string
  description: string
  updated: string
  children: ReactNode
}

/**
 * Shared layout for the standalone legal pages (/privacy, /terms): the
 * landing chrome around a narrow article of short sections.
 */
export function LegalDocument({
  title,
  description,
  updated,
  children,
}: LegalDocumentProps) {
  return (
    <LandingShell>
      <article className="app-gutter pt-24 pb-20 lg:pb-24">
        <div className="mx-auto mt-16 w-full max-w-reading">
          <h1 className="heading-3 text-balance sm:heading-2">{title}</h1>
          <p className="mt-4 caption-2 text-muted-foreground">{description}</p>
          <p className="mt-1 caption-2 text-muted-foreground">
            Last updated {updated}
          </p>
          {children}
        </div>
      </article>
    </LandingShell>
  )
}

/** One titled block of prose inside a legal document. */
export function LegalSection({
  id,
  title,
  children,
}: {
  id: string
  title: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby={id} className="mt-12">
      <h2 id={id} className="heading-6">
        {title}
      </h2>
      <div className="mt-4 flex flex-col gap-4 body-3 text-pretty text-muted-foreground">
        {children}
      </div>
    </section>
  )
}
