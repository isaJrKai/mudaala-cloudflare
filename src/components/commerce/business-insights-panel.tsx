'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, Eye, MessageCircle, RefreshCw, Share2, TrendingUp } from 'lucide-react'
import { apiGet } from '@/lib/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

type Period = '7d' | '30d' | '90d'

type BusinessAnalytics = {
  period: Period
  since: string
  sales: Array<{
    currency: string
    completedSales: number
    recordedRevenue: number
    estimatedGrossProfit: number | null
    saleLines: number
    linesWithKnownCost: number
    costCoverage: number | null
  }>
  engagement: {
    views: number
    callClicks: number
    whatsappClicks: number
    shareClicks: number
    contactClicks: number
    topListings: Array<{
      listingId: string
      title: string
      views: number
      callClicks: number
      whatsappClicks: number
      shareClicks: number
    }>
  }
  shopEngagement: {
    views: number
    callClicks: number
    whatsappClicks: number
    shareClicks: number
    contactClicks: number
  }
  shopSearch: {
    terms: Array<{ term: string; searches: number; zeroResultSearches: number; contactClicks: number }>
  }
  conversationSales: {
    productConversations: number
    convertedConversations: number
    conversionRate: number | null
  }
  repeatBuyers: {
    identifiedContacts: number
    repeatContacts: number
    repeatSales: number
    repeatContactRate: number | null
  }
  activeBusinessProducts: number
  inventoryTrackedProducts: number
}

function number(value: number) {
  return Math.max(0, value).toLocaleString()
}

function money(value: number, currency: string) {
  try {
    return new Intl.NumberFormat('en-UG', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value)
  } catch {
    return `${currency} ${number(value)}`
  }
}

function InsightMetric({ label, value, note, icon }: {
  label: string
  value: number
  note: string
  icon: React.ReactNode
}) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        {icon}<span>{label}</span>
      </div>
      <p className="mt-2 text-xl font-bold tabular-nums">{number(value)}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  )
}

/** Insights use recorded events only. They deliberately do not imply unique reach or confirmed sales. */
export function BusinessInsightsPanel() {
  const [period, setPeriod] = useState<Period>('30d')
  const query = useQuery({
    queryKey: ['my-business-analytics', period],
    queryFn: () => apiGet<BusinessAnalytics>(`/api/my/business-analytics?period=${period}`),
    staleTime: 60_000,
  })
  const data = query.data
  const maxViews = Math.max(1, ...(data?.engagement.topListings.map((item) => item.views) ?? []))

  return (
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2"><BarChart3 className="size-5" aria-hidden /> Business insights</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">Understand which products attract attention and how customers try to contact you.</p>
        </div>
        <div className="flex shrink-0 gap-1" aria-label="Analytics reporting period">
          {(['7d', '30d', '90d'] as const).map((value) => (
            <Button key={value} type="button" size="sm" variant={period === value ? 'default' : 'outline'} aria-pressed={period === value} onClick={() => setPeriod(value)}>
              {value === '7d' ? '7 days' : value === '30d' ? '30 days' : '90 days'}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {query.isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
            {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}
          </div>
        ) : query.isError || !data ? (
          <div className="rounded-lg border border-dashed p-5 text-sm">
            <p>We couldn't load your business insights right now.</p>
            <Button className="mt-3" size="sm" variant="outline" onClick={() => void query.refetch()}><RefreshCw className="mr-2 size-3.5" aria-hidden /> Try again</Button>
          </div>
        ) : (
          <>
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label={`Engagement for the last ${period}`}>
              <InsightMetric label="Product views" value={data.engagement.views} note="Recorded product-page views" icon={<Eye className="size-4" aria-hidden />} />
              <InsightMetric label="Contact taps" value={data.engagement.contactClicks} note="Call and WhatsApp taps" icon={<MessageCircle className="size-4" aria-hidden />} />
              <InsightMetric label="Shop views" value={data.shopEngagement.views} note="Recorded public shop-page views" icon={<TrendingUp className="size-4" aria-hidden />} />
              <InsightMetric label="Shares" value={data.engagement.shareClicks} note="Share or copy-link taps" icon={<Share2 className="size-4" aria-hidden />} />
            </section>

            <section className="rounded-lg border p-4" aria-label="Product conversations linked to completed sales">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">Conversations that became sales</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Product enquiry threads opened in the selected period.</p>
                </div>
                <span className="rounded-md bg-secondary px-2 py-1 text-xs font-medium">Conversation outcomes</span>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Product conversations</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{number(data.conversationSales.productConversations)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Linked completed sales</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{number(data.conversationSales.convertedConversations)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Thread conversion</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">{data.conversationSales.conversionRate === null ? 'N/A' : String(data.conversationSales.conversionRate) + '%'}</p>
                </div>
              </div>
              <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                A conversation counts once when at least one completed sale is linked to it. Walk-in or unlinked sales and wholesale conversations are excluded. These are conversation threads, not unique buyers or payment-verified orders.
              </p>
            </section>

            <section className="rounded-lg border p-4" aria-label="Buyer-confirmed repeat purchase signals">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">Repeat purchase signals</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Based on completed sales that buyers confirmed in the selected period.</p>
                </div>
                <span className="rounded-md bg-secondary px-2 py-1 text-xs font-medium">Retention</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Identified contacts</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{number(data.repeatBuyers.identifiedContacts)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Repeat contacts</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{number(data.repeatBuyers.repeatContacts)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Sales from repeat contacts</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{number(data.repeatBuyers.repeatSales)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-muted-foreground">Repeat contact rate</p>
                  <p className="mt-1 text-xl font-semibold tabular-nums">{data.repeatBuyers.repeatContactRate === null ? 'N/A' : String(data.repeatBuyers.repeatContactRate) + '%'}</p>
                </div>
              </div>
              <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                Counts use a private matching key created only after buyer confirmation. Only the aggregate totals are shown. Contacts who do not confirm a sale are not included, and one person using different accounts may be counted separately.
              </p>
            </section>

            <section className="rounded-lg border p-4" aria-label="What buyers search for in this shop">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">What buyers search for</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Repeated searches in this shop's catalogue over the selected period.</p>
                </div>
                <span className="rounded-md bg-secondary px-2 py-1 text-xs font-medium">Shop demand</span>
              </div>
              {data.shopSearch.terms.length ? (
                <ul className="mt-4 divide-y">
                  {data.shopSearch.terms.slice(0, 12).map((item) => (
                    <li key={item.term} className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm">
                      <span className="font-medium capitalize">{item.term}</span>
                      <span className="flex items-center gap-3 text-xs text-muted-foreground">
                        <span>{number(item.searches)} searches</span>
                        {item.zeroResultSearches > 0 ? <span className="font-semibold text-amber-700 dark:text-amber-300">{number(item.zeroResultSearches)} no matches</span> : null}
                        {item.contactClicks > 0 ? <span>{number(item.contactClicks)} contact taps</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-4 rounded-md bg-muted/50 p-4 text-sm text-muted-foreground">As buyers search this shop, repeated words will appear here. Search words seen only once are hidden.</p>
              )}
              <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">Mudaala stores privacy-screened search phrases as daily totals for this shop only, not buyer identities or contact details. No-match counts reflect the full search against this shop's active catalogue. Contact taps are not confirmed messages.</p>
            </section>

            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-lg border p-4">
                <h3 className="font-semibold">Products getting attention</h3>
                <p className="mt-1 text-xs text-muted-foreground">Ranked by recorded views in this period.</p>
                {data.engagement.topListings.length ? (
                  <ol className="mt-4 space-y-4">
                    {data.engagement.topListings.map((item) => (
                      <li key={item.listingId} className="space-y-1.5">
                        <div className="flex items-start justify-between gap-3 text-sm">
                          <span className="min-w-0 break-words">{item.title}</span>
                          <span className="shrink-0 font-semibold tabular-nums">{number(item.views)}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${item.title}: ${number(item.views)} views`}>
                          <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(2, item.views / maxViews * 100)}%` }} />
                        </div>
                        <p className="text-xs text-muted-foreground">{number(item.callClicks)} call taps · {number(item.whatsappClicks)} WhatsApp taps · {number(item.shareClicks)} shares</p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-4 rounded-md bg-muted/50 p-4 text-sm text-muted-foreground">No product engagement has been recorded for this period yet. As buyers view products and tap contact links, useful patterns will appear here.</p>
                )}
              </div>

              <div className="rounded-lg border p-4">
                <h3 className="font-semibold">Recorded sales</h3>
                <p className="mt-1 text-xs text-muted-foreground">Based on sales you entered in Mudaala, not payment-processor confirmation.</p>
                {data.sales.length ? (
                  <div className="mt-4 space-y-3">
                    {data.sales.map((sale) => (
                      <div key={sale.currency} className="rounded-md bg-muted/40 p-3">
                        <p className="text-xs text-muted-foreground">{sale.currency} · {number(sale.completedSales)} completed recorded sales</p>
                        <p className="mt-1 text-xl font-bold tabular-nums">{money(sale.recordedRevenue, sale.currency)}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {sale.estimatedGrossProfit === null
                            ? 'Profit unavailable: some item costs have not been recorded.'
                            : `Estimated gross profit: ${money(sale.estimatedGrossProfit, sale.currency)}`}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-4 rounded-md bg-muted/50 p-4 text-sm text-muted-foreground">No completed sales were recorded for this period. You can still use product views and contact taps to understand customer interest.</p>
                )}
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div><p className="text-muted-foreground">Products in catalogue</p><p className="mt-1 font-semibold tabular-nums">{number(data.activeBusinessProducts)}</p></div>
                  <div><p className="text-muted-foreground">Tracking stock</p><p className="mt-1 font-semibold tabular-nums">{number(data.inventoryTrackedProducts)}</p></div>
                </div>
              </div>
            </section>
            <p className="text-xs text-muted-foreground">
              These figures are not unique people reached, ad impressions, confirmed enquiries or verified payments. Call and WhatsApp counts record button taps only. Audience demographics are not shown because Mudaala does not currently collect reliable, consented demographic data for this purpose.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}
