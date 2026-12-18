#!/usr/bin/env node
// Invite someone to the Power Genie dashboard through POST /api/invite.
//
// The admin key goes in the Authorization header. Never put it in the URL:
// query strings end up in server logs and browser history, and the endpoint
// no longer accepts ?admin_key=.
//
// Usage:
//   ADMIN_INVITE_KEY=... node scripts/invite-member.mjs --email new.person@example.com --name "New Person"
//
// Options:
//   --email <address>   required
//   --name <full name>  defaults to "Team Member"
//   --phone <number>    also texts the login details
//   --role admin|owner  omit to keep an existing member's role (new members get admin)
//   --password <temp>   temporary password; omit to have the server generate one
//   --site <url>        defaults to SITE_URL, then https://thepowergenie.theroyeffect.com
//
// The key is read from ADMIN_INVITE_KEY (or EXTRACT_SHARED_SECRET).

import { parseArgs } from 'node:util'

const USAGE = 'Usage: ADMIN_INVITE_KEY=... node scripts/invite-member.mjs --email <address> [--name <name>] [--phone <number>] [--role admin|owner] [--password <temp>] [--site <url>]'

function fail(message) {
  console.error(message)
  process.exit(1)
}

let values
try {
  ;({ values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
      phone: { type: 'string' },
      role: { type: 'string' },
      password: { type: 'string' },
      site: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  }))
} catch (error) {
  fail(`${error.message}\n${USAGE}`)
}

if (values.help) {
  console.log(USAGE)
  process.exit(0)
}

const key = (process.env.ADMIN_INVITE_KEY || process.env.EXTRACT_SHARED_SECRET || '').trim()
if (!key) fail(`Set ADMIN_INVITE_KEY in the environment.\n${USAGE}`)

const email = (values.email || '').trim()
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(`A valid --email is required.\n${USAGE}`)

if (values.role && values.role !== 'admin' && values.role !== 'owner') fail('--role must be admin or owner.')

const site = (values.site || process.env.SITE_URL || 'https://thepowergenie.theroyeffect.com').replace(/\/+$/, '')

const body = { email, name: values.name || 'Team Member' }
if (values.phone) body.phone = values.phone
if (values.role) body.role = values.role
if (values.password) body.temporaryPassword = values.password

const response = await fetch(`${site}/api/invite`, {
  method: 'POST',
  headers: {
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
  },
  body: JSON.stringify(body),
})

const text = await response.text()
let result
try {
  result = JSON.parse(text)
} catch {
  result = { error: text.slice(0, 300) }
}

if (response.status === 401) fail('The server rejected the admin key (401). Check ADMIN_INVITE_KEY.')
if (!response.ok || result.ok === false) {
  fail(`Invite failed (${response.status}): ${result.message || result.error || 'unknown error'}`)
}

console.log(`Invited ${email}. Email sent: ${result.emailSent ? 'yes' : 'no'}, text sent: ${result.smsSent ? 'yes' : 'no'}.`)
