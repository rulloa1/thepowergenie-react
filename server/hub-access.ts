import { json } from './http.js'
import { requireHubMember } from './hub-member.js'

export async function handleHubAccess(request: Request): Promise<Response> {
  const member = await requireHubMember(request)
  return json({
    id: member.id,
    email: member.email,
    full_name: member.fullName,
    role: member.role,
  })
}
