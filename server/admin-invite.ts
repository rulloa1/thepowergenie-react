import { randomBytes } from 'node:crypto'
import { supabaseConfig, supabaseFetch } from './supabase.js'
import { sendCustomEmail, sendCustomSms } from './notify.js'

/** A fresh random password per invite. Never a shared default. */
function randomPassword(): string {
  return `Pg-${randomBytes(18).toString('base64url')}`
}

export async function inviteDashboardMember(input: {
  email: string
  phone?: string
  name: string
  temporaryPassword?: string
  /** Omit to keep an existing member's role (new members get 'admin'). */
  role?: 'admin' | 'owner'
}): Promise<{ ok: boolean; message: string; emailSent: boolean; smsSent: boolean }> {
  const email = input.email.trim().toLowerCase()
  const name = input.name.trim() || 'Team Member'
  const phone = input.phone?.trim()
  const failed = (message: string) => ({ ok: false, message, emailSent: false, smsSent: false })

  // 1. Ensure allowlist has entry. Without an explicit role, an existing row
  // (and its role) is left untouched; a new row starts as admin.
  const { url, key } = supabaseConfig()
  const allowRes = await supabaseFetch('/rest/v1/hub_allowlist', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      prefer: `${input.role ? 'resolution=merge-duplicates' : 'resolution=ignore-duplicates'},return=minimal`,
    },
    body: JSON.stringify([{ email, role: input.role || 'admin', full_name: name }]),
  })
  if (!allowRes.ok) {
    console.error('invite_allowlist_failed', allowRes.status)
    return failed('Could not add this email to the dashboard allowlist.')
  }

  // 2. Create the auth user. An existing user keeps their current password:
  // a re-invite must not reset someone's credentials.
  const password = input.temporaryPassword || randomPassword()
  const userRes = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name },
    }),
  })
  // GoTrue also answers 422 for a weak password or other validation errors, so
  // only an "email already registered" error means the login already exists.
  let existingUser = false
  if (userRes.status === 422) {
    const err = (await userRes.json().catch(() => ({}))) as { error_code?: string; msg?: string; message?: string }
    existingUser =
      err.error_code === 'email_exists' || /already (been )?registered/i.test(err.msg || err.message || '')
  }
  if (!userRes.ok && !existingUser) {
    console.error('invite_user_create_failed', userRes.status)
    return failed('Could not create the dashboard login.')
  }
  const passwordLine = existingUser
    ? 'Password: use your existing password (or "Forgot password" on the sign-in page)'
    : `Temporary Password: ${password}`

  // 3. Send Email notification
  const emailSubject = 'Your Power Genie Referral Hub Access & Login Info'
  const emailBody = `Hi ${name},

You have been granted access to The Power Genie Referral Hub dashboard.

Here is your login info:
• Dashboard: https://thepowergenie.theroyeffect.com/dashboard
• Login Email: ${email}
• ${passwordLine}

Please log in to review customer leads, appointments, and smart meter historical electric data.

Welcome aboard!
The Power Genie Team`

  const emailSent = await sendCustomEmail(email, emailSubject, emailBody)

  // 4. Send SMS notification
  let smsSent = false
  if (phone) {
    const cleanPhone = phone.startsWith('+') ? phone : `+1${phone.replace(/\D/g, '')}`
    const smsBody = `Power Genie: Hi ${name}, your dashboard login is ready!
URL: https://thepowergenie.theroyeffect.com/dashboard
Email: ${email}
${passwordLine}`
    smsSent = await sendCustomSms(cleanPhone, smsBody)
  }

  return {
    ok: true,
    message: `Invite processed. Email sent: ${emailSent}, SMS sent: ${smsSent}`,
    emailSent,
    smsSent,
  }
}
