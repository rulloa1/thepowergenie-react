import { randomUUID } from 'node:crypto'
import { assertBillBytes, safeFileName } from './files.js'
import { HttpError, honeypotTripped, isRecord } from './http.js'
import { openReceipt } from './receipt.js'
import { deleteObject, downloadObject, insertRow, moveObject, supabaseFetch } from './supabase.js'

/**
 * The unlisted /bill link. A customer who is already in the pipeline sends
 * only their ESI ID, the account number from the bill, and the file.
 *
 * No lead, appointment, referral field, or consent record is created here.
 * The ESI ID is matched against powergenie_customers and the bill is attached
 * to that customer the same way the assistant attaches one: a private object
 * under customers/{id}/light_bill plus a powergenie_files row.
 *
 * A missing ESI ID is answered with a phone number, not a new lead, so a typo
 * cannot quietly create a duplicate customer.
 */

function digits(value: string): string {
  return value.replace(/\D/g, '')
}

async function findCustomerId(esiid: string): Promise<string | null> {
  const params = new URLSearchParams()
  params.set('select', 'id')
  params.set('esiid', `eq.${esiid}`)
  params.set('order', 'created_at.desc')
  params.set('limit', '1')
  const response = await supabaseFetch(`/rest/v1/powergenie_customers?${params.toString()}`)
  if (!response.ok) {
    console.error('bill_intake_lookup_failed', response.status)
    throw new HttpError(502, 'We could not check that ESI ID just now. Please try again.')
  }
  const rows = (await response.json()) as Array<{ id?: unknown }>
  const id = rows[0]?.id
  return typeof id === 'string' && id ? id : null
}

async function patchCustomer(customerId: string, patch: Record<string, unknown>): Promise<void> {
  const response = await supabaseFetch(`/rest/v1/powergenie_customers?id=eq.${encodeURIComponent(customerId)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
    body: JSON.stringify(patch),
  })
  if (!response.ok) {
    console.error('bill_intake_patch_failed', response.status)
    throw new HttpError(502, 'The bill was saved but we could not update the file. Please call Horace.')
  }
}

export async function saveBillIntake(body: unknown, now = new Date()): Promise<'sent' | 'honeypot'> {
  if (!isRecord(body)) throw new HttpError(400, 'Invalid request.')
  if (honeypotTripped(body.pg_leave_blank)) return 'honeypot'

  const esiid = digits(typeof body.esiid === 'string' ? body.esiid : '')
  if (!/^\d{17,22}$/.test(esiid)) {
    throw new HttpError(400, 'Enter the ESI ID from the bill. It is 17 to 22 digits.')
  }
  const accountNumber = String(body.accountNumber ?? '')
    .replace(/[^A-Za-z0-9 .-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
  if (accountNumber.length < 3) {
    throw new HttpError(400, 'Enter the account number printed on your bill.')
  }
  if (typeof body.receipt !== 'string' || !body.receipt) {
    throw new HttpError(400, 'Attach your bill before sending.')
  }

  const receipt = openReceipt(body.receipt)
  const bytes = await downloadObject(receipt.path)
  const mimeType = assertBillBytes(bytes, receipt.mimeType)

  const customerId = await findCustomerId(esiid)
  if (!customerId) {
    await deleteObject(receipt.path)
    throw new HttpError(
      404,
      'We could not find that ESI ID on file. Call or text Horace at 510-241-7007 and he will add you.',
    )
  }

  const fileName = safeFileName(receipt.fileName, mimeType)
  const fileId = randomUUID()
  const finalPath = `customers/${customerId}/light_bill/${fileId}-${fileName}`
  const createdAt = now.toISOString()

  await moveObject(receipt.path, finalPath)
  await insertRow('powergenie_files', {
    id: fileId,
    customer_id: customerId,
    uploaded_by: null,
    uploader_name: 'Shared bill link',
    category: 'light_bill',
    file_name: fileName,
    mime_type: mimeType,
    size_bytes: bytes.byteLength,
    storage_path: finalPath,
    created_at: createdAt,
  })
  await patchCustomer(customerId, { account_number: accountNumber, updated_at: createdAt })
  await insertRow('powergenie_activity', {
    id: randomUUID(),
    customer_id: customerId,
    actor_id: null,
    actor_name: 'Shared bill link',
    type: 'bill_upload',
    message: `Customer uploaded a light bill from the shared link. Account number: ${accountNumber}. File: ${fileName}.`,
    created_at: createdAt,
  })

  return 'sent'
}
