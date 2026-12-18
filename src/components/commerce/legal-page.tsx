// Shared server component for the public policy and programme terms pages.
// The source of truth lives in content/*.md. Documents are imported as text
// at build time so the Cloudflare Worker does not depend on runtime disk reads.
// A missing map entry renders an honest placeholder instead of crashing.
// (The site footer comes from the root layout - every route gets it once.)

import Link from 'next/link'
import type { Metadata } from 'next'
import { markdownHeadingId, renderMarkdown } from '@/lib/markdown'
import businessTermsMarkdown from '../../../content/business-terms.md'
import mvpPartnerTermsMarkdown from '../../../content/mvp-partner-terms.md'
import privacyMarkdown from '../../../content/privacy.md'
import safetyMarkdown from '../../../content/safety.md'
import termsMarkdown from '../../../content/terms.md'

interface LegalDoc {
  file: string
  title: string
  description: string
}

const legalDocumentSources: Record<string, string> = {
  'business-terms.md': businessTermsMarkdown,
  'mvp-partner-terms.md': mvpPartnerTermsMarkdown,
  'privacy.md': privacyMarkdown,
  'safety.md': safetyMarkdown,
  'terms.md': termsMarkdown,
}

export function legalPageMetadata({ title, description }: LegalDoc): Metadata {
  return { title, description }
}

export function LegalPage({ file, title, description }: LegalDoc) {
  // Markdown documents are imported as text at build time. Keeping the
  // content in the Worker module avoids runtime filesystem assumptions.
  const source = legalDocumentSources[file] ?? null

  // The page supplies the document title; the markdown's own first "# "
  // heading would only duplicate it, so it is dropped before rendering.
  const body = source?.replace(/^\s*#\s+.*\n/, '') ?? null
  const contents = body
    ? body.split('\n').flatMap((line) => {
        const heading = /^##\s+(.+)$/.exec(line.trim())
        return heading ? [{ title: heading[1]!, id: markdownHeadingId(heading[1]!) }] : []
      })
    : []

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b bg-primary px-4 py-3 text-primary-foreground">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between">
          <Link href="/" className="font-display text-lg font-bold lowercase tracking-tight">
            mudaala
          </Link>
          <Link href="/" className="text-sm underline underline-offset-2 opacity-90 hover:opacity-100">
            Back to the market
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <h1 className="mb-2 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mb-8 text-muted-foreground">{description}</p>
        {body === null ? (
          <div className="rounded-xl border border-dashed p-6 text-muted-foreground">
            This document is being written. It will appear here as soon as the text is in
            <code className="mx-1 rounded bg-muted px-1 py-0.5 text-sm">content/{file}</code>.
          </div>
        ) : (
          <>
            {contents.length > 1 ? (
              <details className="mb-8 rounded-xl border bg-card p-4">
                <summary className="cursor-pointer list-none text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">On this page <span className="ml-1 text-xs font-normal text-muted-foreground">({contents.length} sections)</span></summary>
                <nav aria-label="On this page" className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-2">
                  {contents.map((item) => <a key={item.id} href={'#' + item.id} className="text-sm text-primary underline-offset-4 hover:underline">{item.title}</a>)}
                </nav>
              </details>
            ) : null}
            <article className="text-[15px] text-foreground/90">{renderMarkdown(body)}</article>
          </>
        )}
      </main>
    </div>
  )
}
