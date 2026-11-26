import { app, faq } from '../helpers'
const S = 'src/lib/merchant-operations.ts; src/app/api/my/sales; src/app/api/my/business-products/[id]/stock'
export const salesStock = [
  faq('sales.record', 'sales-stock', 'live',
    ['How do I record a sale?', 'I sold something, write it down', 'Add a sale to my records'],
    'After a sale has actually happened, send /sale PRODUCT NAME QUANTITY. I will ask you to confirm before recording it. Once confirmed, the sale is added to your Mudaala business records and tracked stock is reduced. This records what you report; it does not verify that payment was received.',
    { action: app(), src: S, note: 'Use an exact product name. The bot requires confirmation before changing records.' }),
  faq('sales.export', 'sales-stock', 'partial',
    ['Can I export my sales records?', 'Download my business records', 'Give me my sales report'],
    'Your business records can be exported from your shop dashboard.',
    { action: app(), src: 'src/app/api/my/business-export/route.ts', needs: 'Confirm export UI path and format' }),
  faq('stock.update', 'sales-stock', 'live',
    ['How do I update my stock?', 'Change how many items I have', 'Track my stock', 'Record stock coming in'],
    'Send /stock to see recorded balances. To record stock received, use /restock PRODUCT NAME QUANTITY. I will ask you to confirm before changing the stock ledger. You can also manage inventory in My Business.',
    { action: app(), src: S, note: 'Bot commands update the same BusinessProduct and StockMovement records as the app.' }),
  faq('supplier.availability', 'sales-stock', 'live',
    ['How do I update supplier stock?', 'Confirm wholesale availability', 'Tell retailers what stock I have'],
    'Send /supply to review your private supplier catalogue. To confirm a product, use /supplystatus PRODUCT NAME IN_STOCK QUANTITY, /supplystatus PRODUCT NAME AVAILABLE_ON_ORDER or /supplystatus PRODUCT NAME OUT_OF_STOCK. Each confirmation is time-limited; expired availability is shown as needing confirmation.',
    { action: app(), src: 'src/lib/merchant-operations.ts; src/app/api/my/supplier-catalogue/[id]/availability/route.ts' }),
  faq('sales.expense', 'sales-stock', 'unverified',
    ['How do I record expenses?', 'Add a cost to my records', 'I spent money on stock'],
    'Expense recording is not currently available through this assistant.',
    { src: 'none', needs: 'Expense records are not part of this inventory implementation' }),
]
