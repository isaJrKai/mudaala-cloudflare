/**
 * Wholesale retailer partnership workflow integration test.
 * Runs only against the disposable CI database and local Next app.
 * Covers programme ownership, required criteria, terms snapshots,
 * applications, information requests, resubmission and approval isolation.
 */
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) throw new Error('DATABASE_URL is required for wholesale partnership tests')
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl, max: 5 }) })
const BASE = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
const suffix = randomUUID().replaceAll('-', '').slice(0, 12)
const userIds: string[] = []
const sessionIds: string[] = []

type TestUser = { id: string; token: string; phone: string }
async function createUser(label: string): Promise<TestUser> {
  const phone = '+2567' + String(Math.floor(10_000_000 + Math.random() * 89_999_999))
  const user = await db.user.create({
    data: { phone, name: 'Wholesale test ' + label + ' ' + suffix, country: 'UG', passwordHash: 'test-only-not-a-login-secret' },
    select: { id: true, phone: true },
  })
  userIds.push(user.id)
  const token = randomBytes(32).toString('hex')
  await db.session.create({ data: { id: token, userId: user.id, expiresAt: new Date(Date.now() + 60 * 60 * 1000) } })
  sessionIds.push(token)
  await db.businessProfile.create({ data: { userId: user.id, businessName: 'Test ' + label + ' shop ' + suffix, phone: user.phone } })
  return { id: user.id, phone: user.phone, token }
}

function assertStatus(actual: number, expected: number, label: string) {
  assert.equal(actual, expected, label + ': expected HTTP ' + expected + ', got ' + actual)
}

async function requestJson(path: string, options: RequestInit = {}, token?: string) {
  const headers = new Headers(options.headers)
  headers.set('content-type', 'application/json')
  headers.set('origin', BASE)
  if (token) headers.set('authorization', 'Bearer ' + token)
  const response = await fetch(BASE + path, { ...options, headers })
  const body = await response.json().catch(() => ({}))
  return { status: response.status, body }
}

async function run() {
  const wholesaler = await createUser('wholesaler')
  const retailer = await createUser('retailer')
  const outsider = await createUser('outsider')
  const requirements = [
    { id: 'active-shop', label: 'Operate an active retail business', description: '', kind: 'REQUIRED' },
    { id: 'territory', label: 'Serve the agreed distribution area', description: '', kind: 'REQUIRED' },
    { id: 'category-experience', label: 'Have experience in this product category', description: '', kind: 'PREFERRED' },
  ]
  const termsText = 'Retailers must keep product handling standards and follow agreed brand guidance.'
  const published = await requestJson('/api/my/wholesale-programme', {
    method: 'PUT',
    body: JSON.stringify({
      title: 'Approved Retailer Network ' + suffix,
      description: 'A wholesale partnership for independent retailers serving customers in our distribution territory.',
      status: 'PUBLISHED',
      requirements,
      benefits: ['Access to wholesale purchasing terms', 'Direct relationship with the wholesaler'],
      termsText,
    }),
  }, wholesaler.token)
  assertStatus(published.status, 200, 'wholesaler publishes retailer programme')
  const programmeId = published.body.programme?.id
  assert.ok(programmeId, 'programme id returned')

  const missingAnswer = await requestJson('/api/wholesale/programmes/' + programmeId + '/apply', {
    method: 'POST',
    body: JSON.stringify({ answers: { 'active-shop': 'Yes' }, acceptTerms: true }),
  }, retailer.token)
  assertStatus(missingAnswer.status, 400, 'required retailer standards cannot be skipped')

  const missingTerms = await requestJson('/api/wholesale/programmes/' + programmeId + '/apply', {
    method: 'POST',
    body: JSON.stringify({ answers: { 'active-shop': 'Yes', territory: 'Kampala' } }),
  }, retailer.token)
  assertStatus(missingTerms.status, 400, 'additional wholesaler terms require explicit acceptance')

  const applicationResponse = await requestJson('/api/wholesale/programmes/' + programmeId + '/apply', {
    method: 'POST',
    body: JSON.stringify({ answers: { 'active-shop': 'Yes, I run a shop.', territory: 'Kampala' }, acceptTerms: true, applicantMessage: 'I would like to stock your products.' }),
  }, retailer.token)
  assertStatus(applicationResponse.status, 201, 'retailer submits an application')
  const applicationId = applicationResponse.body.application?.id
  assert.ok(applicationId, 'application id returned')
  const stored = await db.wholesaleApplication.findUnique({ where: { id: applicationId } })
  assert.equal(stored?.programmeTitleSnapshot, 'Approved Retailer Network ' + suffix, 'programme title is snapshotted')
  assert.equal((stored?.requirementsSnapshot as Array<{id:string}>).length, 3, 'criteria are snapshotted')
  assert.equal(stored?.acceptedTermsText, termsText, 'accepted terms are snapshotted')
  assert.ok(stored?.acceptedTermsAt instanceof Date, 'terms acceptance timestamp is stored')

  const duplicate = await requestJson('/api/wholesale/programmes/' + programmeId + '/apply', {
    method: 'POST', body: JSON.stringify({ answers: { 'active-shop': 'Yes', territory: 'Kampala' }, acceptTerms: true }),
  }, retailer.token)
  assertStatus(duplicate.status, 409, 'retailer cannot create duplicate application')

  const publicProgrammes = await requestJson('/api/wholesale/programmes', {}, retailer.token)
  assertStatus(publicProgrammes.status, 200, 'retailer can discover published programmes')
  assert.ok(publicProgrammes.body.programmes.some((item: {id:string}) => item.id === programmeId), 'published programme appears in discovery')

  const ownerInbox = await requestJson('/api/my/wholesale-applications', {}, wholesaler.token)
  assertStatus(ownerInbox.status, 200, 'wholesaler can review applications')
  assert.ok(ownerInbox.body.applications.some((item: {id:string}) => item.id === applicationId), 'wholesaler sees application')

  const outsiderDecision = await requestJson('/api/my/wholesale-applications/' + applicationId, {
    method: 'PATCH', body: JSON.stringify({ decision: 'APPROVE' }),
  }, outsider.token)
  assertStatus(outsiderDecision.status, 404, 'unrelated wholesaler cannot review application')

  const requestInfo = await requestJson('/api/my/wholesale-applications/' + applicationId, {
    method: 'PATCH', body: JSON.stringify({ decision: 'NEEDS_INFO', message: 'Please explain your shop operating area.' }),
  }, wholesaler.token)
  assertStatus(requestInfo.status, 200, 'wholesaler requests more information')
  assert.equal(requestInfo.body.application.status, 'NEEDS_INFO', 'application moves to needs information')

  const noRequiredAnswers = await requestJson('/api/wholesale/my-applications/' + applicationId, {
    method: 'PATCH', body: JSON.stringify({ answers: { 'active-shop': 'Yes' } }),
  }, retailer.token)
  assertStatus(noRequiredAnswers.status, 400, 'retailer must complete all required criteria when resubmitting')

  const resubmitted = await requestJson('/api/wholesale/my-applications/' + applicationId, {
    method: 'PATCH', body: JSON.stringify({ answers: { 'active-shop': 'Yes, I run a shop.', territory: 'Kampala Central' }, applicantMessage: 'Here are the requested details.' }),
  }, retailer.token)
  assertStatus(resubmitted.status, 200, 'retailer can answer information request')
  assert.equal(resubmitted.body.application.status, 'PENDING', 'resubmitted application returns to review')

  const approved = await requestJson('/api/my/wholesale-applications/' + applicationId, {
    method: 'PATCH', body: JSON.stringify({ decision: 'APPROVE' }),
  }, wholesaler.token)
  assertStatus(approved.status, 200, 'wholesaler approves retailer')
  assert.equal(approved.body.application.status, 'APPROVED', 'retailer partnership application is approved')

  const retailerInbox = await requestJson('/api/wholesale/my-applications', {}, retailer.token)
  assertStatus(retailerInbox.status, 200, 'retailer can track own applications')
  assert.equal(retailerInbox.body.applications[0].status, 'APPROVED', 'retailer sees approval')
  assert.equal(retailerInbox.body.applications[0].requirements.length, 3, 'retailer sees the original criteria snapshot')
  const outsiderInbox = await requestJson('/api/wholesale/my-applications', {}, outsider.token)
  assertStatus(outsiderInbox.status, 200, 'other account can see its own applications')
  assert.equal(outsiderInbox.body.applications.length, 0, 'retailer applications remain private to applicant')

  console.log('Wholesale retailer partnership workflow passed: programme ownership, qualification, terms snapshots, application, information request, resubmission, approval and tenant isolation.')
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
}).finally(async () => {
  if (userIds.length) await db.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined)
  await db.$disconnect()
})
