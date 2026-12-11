import { randomUUID } from 'node:crypto'
import { normalizeBill, billAmount } from '../supabase/functions/_shared/bill.js'
import { SMT_CONSENT_TEXT, TCPA_VERSION, type BillFields, type Confirmation, type LeadPayload, type Slot } from '../shared/types.js'
import { HttpError, honeypotTripped, isRecord } from './http.js'
import { notifyNewLead } from './notify.js'
import { loadSlotRules } from './slot-rules.js'
import { chicagoDate, listSlots, overlapsSlot } from './slots.js'
import { assertBillBytes } from './files.js'
import { assistantAvailabilityBusy, syncAssistantConsult } from './google-calendar.js'
import { insertRow, downloadObject, moveObject, takenAppointments, hubBusyIntervals, customerAppointment, deleteRowById } from './supabase.js'
import { openReceipt, type UploadReceipt } from './receipt.js'
import { refreshSmtAuthorizations } from './smt/store.js'
import { pauseSequenceOnBooking } from './sequence.js'

/**
 * Hub assumptions (schema in powergenie-hub-schema.sql):
 *
 * - The pipeline label "1 - Bill Received" is stored as `bill_received`.
 *   That is the first value allowed by the stage check. There is no earlier
 *   stage, so a consult booked without a bill still uses `bill_received`.
 *   The activity row says whether a bill file was attached.
 * - `acknowledged = 0` leaves the lead unacknowledged for Horace.
 * - `appointment_date` is the slot start as an ISO string with the Chicago
 *   offset, for example 2026-10-27T10:00:00-05:00. The column is text.
 * - `next_step` is exactly "Horace: run savings calc".
 *   `next_step_due` is the Chicago calendar date of that slot.
 * - `date_sent_to_horace` and `logged_on` are that Chicago calendar date
 *   (YYYY-MM-DD). The website delivers the lead straight into Horace's queue.
 * - `created_by`, `actor_id`, and `uploaded_by` are null because the visitor
 *   is not a hub user. `actor_name` is "Website assistant".
 * - Phone and email are stored on the customer row. TCPA consent and preferred
 *   windows still go in `notes`. Chat transcripts are not stored.
 * - `avg_kwh_per_day` and `est_cents_per_kwh` are derived only when the bill
 *   itself has the inputs. They are not a solar quote.
 * - Files live in the private `powergenie` bucket. The link is a
 *   `powergenie_files` row with category `light_bill` and `storage_path`
 *   `customers/{customerId}/light_bill/{fileId}-{fileName}`. No public URL.
 * - Primary keys are text. Website rows use the client request id so a
 *   double-click does not create a second lead.
 * - Slot holds read `appointment_date` and booked `hub_appointments`. A unique
 *   index on `appointment_date` stops two concurrent bookings of one slot
 *   (migration 20261207000000_unique_consult_slot). A hub appointment
 *   that overlaps this consult's window blocks it.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type PreparedLead = {
  customer: Record<string, unknown>
  activity: Record<string, unknown>
  file: Record<string, unknown> | null
  confirmation: Confirmation
  pendingPath: string | null
  finalPath: string | null
  /** Set only when the visitor checked the Smart Meter Texas box. */
  smt: { email: string } | null
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, max)
}

function optionalBill(value: unknown): Partial<BillFields> {
  if (!isRecord(value)) return {}
  return value as Partial<BillFields>
}

function digits(value: string): string {
  return value.replace(/\D/g, '')
}

function money(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 100) / 100
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(/[$,\s]/g, ''))
    if (Number.isFinite(parsed)) return Math.round(parsed * 100) / 100
  }
  return null
}

function quantity(value: unknown, max: number): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) return null
  return parsed
}

export function buildLeadRecords(input: {
  clientRequestId: string
  name: string
  phone: string
  email: string
  serviceAddress: string
  utility: string
  preferredWindows: string
  referralSource: string | null
  slot: Slot
  bill: Partial<BillFields>
  receipt: UploadReceipt | null
  smtEmail?: string | null
  now: Date
  timeZone: string
}): PreparedLead {
  const bill = normalizeBill(input.bill)
  const kwh = quantity(bill.kwhThisPeriod, 100000)
  const daysRaw = quantity(bill.days, 400)
  const days = daysRaw == null ? null : Math.round(daysRaw)
  const current = money(bill.currentCharges)
  const avg = kwh != null && days != null && days > 0 ? Math.round((kwh / days) * 10) / 10 : null
  const cents = kwh != null && kwh > 0 && current != null && current > 0 ? Math.round((current / kwh) * 100 * 1000) / 1000 : null
  const loggedOn = chicagoDate(input.now, input.timeZone)
  const createdAt = input.now.toISOString()
  const customerId = input.clientRequestId
  const fileId = `${customerId}-bill`
  const finalPath = input.receipt ? `customers/${customerId}/light_bill/${fileId}-${input.receipt.fileName}` : null
  const billName = text(bill.customerName, 120)
  const billAddress = text(bill.serviceAddress, 240)
  const notes = [
    'Website assistant lead',
    `Phone: ${input.phone}`,
    `Email: ${input.email}`,
    input.preferredWindows ? `Preferred windows: ${input.preferredWindows}` : null,
    input.referralSource ? `Referral source: ${input.referralSource}` : null,
    billName && billName.toLowerCase() !== input.name.toLowerCase() ? `Name on bill: ${billName}` : null,
    billAddress && billAddress.toLowerCase() !== input.serviceAddress.toLowerCase() ? `Address on bill: ${billAddress}` : null,
    bill.esiid ? `ESI ID: ${bill.esiid}` : null,
    bill.meterNumber ? `Meter: ${bill.meterNumber}` : null,
    'TCPA consent: yes',
    input.smtEmail ? `Smart Meter Texas consent: yes (approval email to ${input.smtEmail})` : null,
    `Consent version: ${TCPA_VERSION}`,
    `Consent at: ${createdAt}`,
    input.receipt ? 'Bill: attached' : 'Bill: not attached',
  ]
    .filter(Boolean)
    .join('\n')

  const customer: Record<string, unknown> = {
    id: customerId,
    created_at: createdAt,
    logged_on: loggedOn,
    created_by: null,
    customer_name: input.name,
    phone: input.phone,
    email: input.email,
    service_address: input.serviceAddress,
    utility: input.utility || 'Not provided',
    account_number: text(bill.accountNumber, 40) || null,
    bill_date: text(bill.billDate, 40) || null,
    rate_plan: text(bill.ratePlan, 40) || null,
    kwh_this_period: kwh,
    days: days != null && days > 0 ? days : null,
    avg_kwh_per_day: avg,
    kwh_same_month_last_year: quantity(bill.kwhSameMonthLastYear, 100000),
    current_charges: current,
    total_due: money(bill.totalDue),
    past_due: money(bill.pastDue),
    est_cents_per_kwh: cents,
    esiid: bill.esiid,
    meter_number: bill.meterNumber,
    tdu: bill.tdu,
    rep_puct_certificate: bill.repPuctCertificate,
    avg_monthly_kwh: bill.avgMonthlyKwh,
    usage_history: bill.usageHistory,
    notes,
    date_sent_to_horace: loggedOn,
    stage: 'bill_received',
    acknowledged: 0,
    acknowledged_at: null,
    acknowledged_by: null,
    date_contacted: null,
    est_monthly_savings: null,
    est_lifetime_savings: null,
    system_size_kw: null,
    panel_count: null,
    proposal_sent_date: null,
    appointment_date: input.slot.start,
    next_step: 'Horace: run savings calc',
    next_step_due: input.slot.start.slice(0, 10),
    horace_notes: null,
    updated_at: createdAt,
  }

  const billPhrase = input.receipt ? 'Bill attached.' : 'No bill attached yet.'
  const activity: Record<string, unknown> = {
    id: `${customerId}-activity`,
    customer_id: customerId,
    actor_id: null,
    actor_name: 'Website assistant',
    type: 'website_lead',
    message: `New lead from the website assistant. ${billPhrase} Consult booked for ${input.slot.label}. TCPA consent recorded.`,
    created_at: createdAt,
  }

  const file = input.receipt && finalPath
    ? {
        id: fileId,
        customer_id: customerId,
        uploaded_by: null,
        uploader_name: input.name,
        category: 'light_bill',
        file_name: input.receipt.fileName,
        mime_type: input.receipt.mimeType,
        size_bytes: 0,
        storage_path: finalPath,
        created_at: createdAt,
      }
    : null

  return {
    customer,
    activity,
    file,
    pendingPath: input.receipt?.path ?? null,
    finalPath,
    confirmation: {
      id: customerId,
      name: input.name,
      slotLabel: input.slot.label,
      phone: input.phone,
      email: input.email,
      billAttached: Boolean(input.receipt),
      smtEmail: input.smtEmail ?? null,
    },
    smt: input.smtEmail ? { email: input.smtEmail } : null,
  }
}

export function parseLead(body: unknown, slots: Slot[], now = new Date()): PreparedLead {
  if (!isRecord(body)) throw new HttpError(400, 'Invalid request.')
  const payload = body as Partial<LeadPayload>
  if (honeypotTripped(payload.pg_leave_blank)) {
    throw new HttpError(204, 'honeypot')
  }
  if (payload.consent !== true) {
    throw new HttpError(400, 'Please agree to be contacted before booking.')
  }
  const clientRequestId = text(payload.clientRequestId, 80)
  if (!UUID.test(clientRequestId)) throw new HttpError(400, 'Please try that booking again.')
  const name = text(payload.name, 120)
  const phone = text(payload.phone, 40)
  const email = text(payload.email, 120).toLowerCase()
  const serviceAddress = text(payload.serviceAddress, 240)
  const utility = text(payload.utility, 80) || 'Not provided'
  const preferredWindows = text(payload.preferredWindows, 400)
  if (name.length < 2) throw new HttpError(400, 'Please enter your name.')
  const phoneDigits = digits(phone)
  if (phoneDigits.length < 10 || phoneDigits.length > 15) throw new HttpError(400, 'Please enter a phone number.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Please enter an email address.')
  if (serviceAddress.length < 5) throw new HttpError(400, 'Please enter the service address.')
  const slot = slots.find(item => item.start === payload.slotStart)
  if (!slot) throw new HttpError(400, 'Please pick an open time.')
  const referralRaw = text(payload.referralSource, 40)
  const referralSource = referralRaw === 'celebrity-solar' || referralRaw === 'hip-hop-solar' || referralRaw === 'gas-genie' ? referralRaw : null
  const bill = optionalBill(payload.bill)
  let smtEmail: string | null = null
  if (payload.smtConsent === true) {
    const esi = typeof bill.esiid === 'string' ? bill.esiid.replace(/[\s-]/g, '') : ''
    const meter = typeof bill.meterNumber === 'string' ? bill.meterNumber.trim() : ''
    if (!/^\d{17,22}$/.test(esi)) throw new HttpError(400, 'Enter the ESI ID from your bill to connect Smart Meter Texas, or uncheck that box.')
    if (!/^[A-Za-z0-9-]{1,30}$/.test(meter)) throw new HttpError(400, 'Enter the meter number from your bill to connect Smart Meter Texas, or uncheck that box.')
    const requested = text(payload.smtEmail, 64).toLowerCase()
    smtEmail = requested || email
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(smtEmail) || smtEmail.length > 64) {
      throw new HttpError(400, 'Enter the email Smart Meter Texas should use.')
    }
  }
  const rules = loadSlotRules()
  return buildLeadRecords({
    clientRequestId,
    name,
    phone,
    email,
    serviceAddress,
    utility,
    preferredWindows,
    referralSource,
    slot,
    bill,
    smtEmail,
    receipt: typeof payload.receipt === 'string' && payload.receipt ? openReceipt(payload.receipt) : null,
    now,
    timeZone: rules.timeZone,
  })
}

async function placeBill(pendingPath: string, finalPath: string, mimeType: string): Promise<number> {
  let bytes: Uint8Array
  let fromPending = true
  try {
    bytes = await downloadObject(pendingPath)
  } catch (error) {
    if (!(error instanceof HttpError)) throw error
    bytes = await downloadObject(finalPath)
    fromPending = false
  }
  assertBillBytes(bytes, mimeType)
  if (fromPending) await moveObject(pendingPath, finalPath)
  return bytes.byteLength
}

/** Moves a placed bill back to its upload path when no customer row will own it. */
async function unplaceBill(prepared: PreparedLead): Promise<void> {
  if (!prepared.pendingPath || !prepared.finalPath || !prepared.file) return
  await moveObject(prepared.finalPath, prepared.pendingPath).catch((error) =>
    console.error('bill_unplace_failed', error instanceof Error ? error.message : error),
  )
}

export async function saveLead(body: unknown, now = new Date()): Promise<Confirmation | 'honeypot'> {
  const rules = loadSlotRules()
  let prepared: PreparedLead
  try {
    const offered = listSlots(rules, now, new Set())
    prepared = parseLead(body, offered, now)
  } catch (error) {
    if (error instanceof HttpError && error.status === 204) return 'honeypot'
    throw error
  }
  const today = chicagoDate(now, rules.timeZone)
  const horizon = new Date(now.getTime() + (rules.horizonDays + 2) * 24 * 60 * 60 * 1000)
  const to = chicagoDate(horizon, rules.timeZone)
  const taken = await takenAppointments(today, to)
  const slotStart = String(prepared.customer.appointment_date)
  const holder = taken.get(slotStart)
  if (holder && holder !== prepared.customer.id) {
    throw new HttpError(409, 'That time was just taken. Please pick another.')
  }
  const hubBusy = await hubBusyIntervals(now.toISOString(), horizon.toISOString())
  if (overlapsSlot(slotStart, rules.durationMinutes, hubBusy)) {
    throw new HttpError(409, 'That time was just taken. Please pick another.')
  }
  const slotEnd = new Date(Date.parse(slotStart) + rules.durationMinutes * 60_000).toISOString()
  // A repeat of this clientRequestId already saved the lead. The Google event
  // created for that booking is the slot itself, so it is not a new conflict.
  // The inserts below are idempotent and return the same confirmation.
  if (holder !== prepared.customer.id) {
    const googleBusy = await assistantAvailabilityBusy(slotStart, slotEnd)
    if (overlapsSlot(slotStart, rules.durationMinutes, googleBusy)) {
      throw new HttpError(409, 'That time was just taken. Please pick another.')
    }
  }
  if (prepared.pendingPath && prepared.finalPath && prepared.file) {
    prepared.file.size_bytes = await placeBill(prepared.pendingPath, prepared.finalPath, String(prepared.file.mime_type))
  }
  const customerWrite = await insertRow('powergenie_customers', prepared.customer)
  if (customerWrite === 'exists') {
    // 409 is either a repeat of this request (same id) or the unique slot index
    // rejecting a concurrent booking by someone else.
    const saved = await customerAppointment(String(prepared.customer.id))
    if (saved === null || Date.parse(saved) !== Date.parse(slotStart)) {
      // No customer row owns the bill, so put it back where the upload landed.
      if (saved === null) await unplaceBill(prepared)
      throw new HttpError(409, 'That time was just taken. Please pick another.')
    }
  }
  const appointmentId = randomUUID()
  let appointmentWrite: 'created' | 'exists' | 'failed' = 'failed'
  if (customerWrite === 'created') {
    // hub_appointments has an exclusion constraint on booked time ranges, so this
    // insert is what really claims the slot against /book and dashboard bookings
    // made since the busy check above. Its 409 means someone else got the time.
    try {
      appointmentWrite = await insertRow('hub_appointments', {
        id: appointmentId,
        starts_at: slotStart,
        ends_at: slotEnd,
        status: 'booked',
        source: 'public',
        customer_name: prepared.confirmation.name,
        phone: prepared.confirmation.phone,
        email: prepared.confirmation.email,
        address: String(prepared.customer.service_address || ''),
        note: String(prepared.customer.notes || '').slice(0, 1000),
      })
    } catch (hubError) {
      console.error('Failed to create hub appointment:', hubError)
    }
    if (appointmentWrite === 'exists') {
      await deleteRowById('powergenie_customers', String(prepared.customer.id))
      await unplaceBill(prepared)
      throw new HttpError(409, 'That time was just taken. Please pick another.')
    }
  }
  if (prepared.file) await insertRow('powergenie_files', prepared.file)
  await insertRow('powergenie_activity', prepared.activity)
  if (customerWrite === 'created') {
    try {
      // Auto-pause any active sequence when a new booking is made
      await pauseSequenceOnBooking(String(prepared.customer.id))
      // Only when the visitor checked the Smart Meter Texas box.
      if (appointmentWrite === 'created' && prepared.smt && prepared.customer.esiid && prepared.customer.meter_number) {
        await insertRow('smt_authorizations', {
          id: randomUUID(),
          appointment_id: appointmentId,
          esi_id: String(prepared.customer.esiid),
          meter_number: String(prepared.customer.meter_number),
          customer_email: prepared.smt.email,
          consent_at: new Date().toISOString(),
          consent_text: SMT_CONSENT_TEXT,
          status: 'pending_setup',
        })
        refreshSmtAuthorizations().catch((err) => console.error('Failed to trigger SMT agreement:', err))
      }
    } catch (hubError) {
      console.error('Failed to pause sequence or create SMT authorization:', hubError)
    }

    await syncAssistantConsult({
      id: prepared.confirmation.id,
      customerName: prepared.confirmation.name,
      phone: prepared.confirmation.phone,
      email: prepared.confirmation.email,
      address: String(prepared.customer.service_address || ''),
      notes: String(prepared.customer.notes || ''),
      appointmentDate: slotStart,
      durationMinutes: rules.durationMinutes,
    })
    const kwh = prepared.customer.kwh_this_period
    await notifyNewLead({
      id: prepared.confirmation.id,
      source: 'assistant',
      name: prepared.confirmation.name,
      address: String(prepared.customer.service_address || ''),
      kwh: typeof kwh === 'number' ? kwh : null,
      amount: billAmount({
        totalDue: typeof prepared.customer.total_due === 'number' ? prepared.customer.total_due : null,
        currentCharges: typeof prepared.customer.current_charges === 'number' ? prepared.customer.current_charges : null,
      }),
      appointment: prepared.confirmation.slotLabel,
      billAttached: prepared.confirmation.billAttached,
    })
  }
  return prepared.confirmation
}

export function newId(): string {
  return randomUUID()
}
