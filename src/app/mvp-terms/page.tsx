import { LegalPage, legalPageMetadata } from '@/components/commerce/legal-page'
import { SiteFooter } from '@/components/commerce/site-footer'

export const metadata = legalPageMetadata({
  file: 'mvp-partner-terms.md',
  title: 'Most Valuable Partner Programme Terms',
  description: 'How Mudaala Most Valuable Partners recommend products, earn shop-funded rewards and resolve questions.',
})

export const dynamic = 'force-dynamic'

export default function MvpTermsPage() {
  return (
    <>
      <LegalPage
        file="mvp-partner-terms.md"
        title="Most Valuable Partner Programme Terms"
        description="The rules for shops, partners and customers taking part in Mudaala product recommendations."
      />
      <SiteFooter />
    </>
  )
}
