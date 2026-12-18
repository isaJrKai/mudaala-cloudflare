import { NextResponse } from 'next/server'

// A share target should be handled by the installed PWA's service worker,
// which can attach the user's same-origin session to the existing safe upload.
// If the worker is unavailable or not controlling this installation, do not
// accept or store the photo here; return the user to Mudaala with a clear retry.
export async function POST(request: Request) {
  const destination = new URL('/', request.url)
  destination.searchParams.set('sellingNowShareError', 'unsupported')
  destination.hash = '/home'
  return NextResponse.redirect(destination, 303)
}
