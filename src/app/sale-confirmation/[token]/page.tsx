import { SaleConfirmationClient } from '@/components/commerce/sale-confirmation-client'

export const dynamic = 'force-dynamic'
export const metadata = {
  title: 'Confirm your purchase | Mudaala',
  description: 'Respond to a Mudaala buyer trade confirmation request.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default async function SaleConfirmationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <SaleConfirmationClient token={token} />
}
