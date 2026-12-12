'use client'

// Landing hero for signed-out visitors on Browse. Brand direction: forest
// green panel, one mango primary action, plain steps, and the real WhatsApp
// logo wherever a step leaves the app. All copy lives in lib/copy.ts; nothing
// here invents shops, products, ratings or activity.

import { MessageCircle, Search, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { copy } from '@/lib/copy'
import { WhatsAppIcon } from './brand-icons'

type Props = {
  onBrowse: () => void
  onSell: () => void
}

const STEP_ICONS = [Search, ShieldCheck, MessageCircle] as const

export function HomeHero({ onBrowse, onSell }: Props) {
  const hero = copy.browse.hero
  return (
    <section
      aria-labelledby="home-hero-heading"
      className="min-w-0 rounded-lg bg-primary px-4 py-6 text-primary-foreground sm:px-8 sm:py-10"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mango">{hero.eyebrow}</p>
      <h2
        id="home-hero-heading"
        className="mt-3 text-3xl font-semibold leading-tight tracking-tight sm:text-5xl"
      >
        {hero.heading}
      </h2>
      <p className="mt-3 max-w-xl text-base leading-relaxed text-primary-foreground/90 sm:text-lg">{hero.sub}</p>

      <div className="mt-5 flex flex-wrap gap-3">
        <Button
          type="button"
          size="lg"
          className="h-12 bg-mango px-6 font-semibold text-primary hover:bg-mango/90"
          onClick={onBrowse}
        >
          {hero.browseCta}
        </Button>
        <Button
          type="button"
          size="lg"
          variant="outline"
          className="h-12 border-primary-foreground/40 bg-transparent px-6 font-semibold text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
          onClick={onSell}
        >
          {hero.sellCta}
        </Button>
      </div>

      <ol aria-label={hero.stepsLabel} className="mt-6 grid gap-3 sm:grid-cols-3">
        {hero.steps.map((step, index) => {
          const Icon = STEP_ICONS[index]
          const isConnect = index === hero.steps.length - 1
          return (
            <li key={step.title} className="min-w-0 rounded-md border border-primary-foreground/20 bg-primary-foreground/5 p-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Icon className="size-4 text-mango" aria-hidden />
                <span>{step.title}</span>
                {isConnect ? <WhatsAppIcon className="ml-auto size-4 text-[#25D366]" /> : null}
              </div>
              <p className="mt-1 text-sm leading-snug text-primary-foreground/85">{step.body}</p>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
