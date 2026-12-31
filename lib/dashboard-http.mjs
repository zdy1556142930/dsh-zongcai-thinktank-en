/** Authenticated same-origin JSON endpoint for the local graphical dashboard. */
import { ControlError } from './control.mjs'

const PATH = '/zongcai-en-dashboard/api'
const MAX_BODY = 64 * 1024

function json(res, status, value) {
  const body = JSON.stringify(value)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store, max-age=0')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Length', Buffer.byteLength(body))
  res.end(body)
}

async function readJson(req) {
  let bytes = 0
  const chunks = []
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > MAX_BODY) throw new ControlError('Request body is too large.', 'ZONGCAI_EN_BODY_TOO_LARGE', 413)
    chunks.push(chunk)
  }
  if (!bytes) return {}
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object')
    return value
  } catch { throw new ControlError('Request body is not a valid JSON object.', 'ZONGCAI_EN_BAD_JSON', 400) }
}

export function createDashboardHandler(coordinator) {
  const control = coordinator.controls
  return async function zongcaiEnDashboardHandler(req, res) {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== PATH) return json(res, 404, { ok: false, error: 'Not found', code: 'NOT_FOUND' })
      if (req.method === 'GET' || req.method === 'HEAD') {
        const sessionId = url.searchParams.get('sessionId') ?? ''
        const missionId = url.searchParams.get('missionId') || undefined
        const value = await control.dashboard(sessionId, missionId)
        return json(res, 200, value)
      }
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' })
      const body = await readJson(req)
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      const missionId = typeof body.missionId === 'string' ? body.missionId : ''
      if (!/^zc-[a-z0-9-]+$/.test(missionId)) throw new ControlError('missionId is missing or malformed.', 'ZONGCAI_EN_BAD_MISSION', 400)
      if (!['pause', 'interrupt', 'abort_node', 'adjust_node', 'reassign_node', 'resume', 'cancel'].includes(body.action)) throw new ControlError('action must be pause / interrupt / abort_node / adjust_node / reassign_node / resume / cancel.', 'ZONGCAI_EN_BAD_ACTION', 400)
      if (!/^[A-Za-z0-9._:-]{1,180}$/.test(sessionId)) throw new ControlError('sessionId is missing or malformed.', 'ZONGCAI_EN_BAD_SESSION', 400)
      const nodeId = typeof body.nodeId === 'string' ? body.nodeId : null
      const value = body.action === 'pause' ? await control.pause(sessionId, missionId)
        : body.action === 'interrupt' ? await control.interruptNow(sessionId, missionId, nodeId)
          : body.action === 'abort_node' ? await control.abortNode(sessionId, missionId, nodeId)
            : body.action === 'adjust_node' ? await control.adjustNode(sessionId, missionId, nodeId, body.adjustment)
              : body.action === 'reassign_node' ? await control.reassignNode(sessionId, missionId, nodeId, body.assignment ?? {})
                : body.action === 'resume' ? await control.resume(sessionId, missionId)
                  : await control.cancel(sessionId, missionId)
      return json(res, 200, value)
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : error?.code === 'ZONGCAI_EN_ALREADY_RUNNING' ? 409 : 500
      return json(res, status, { ok: false, error: String(error?.message ?? error), code: error?.code ?? 'ZONGCAI_EN_DASHBOARD_ERROR' })
    }
  }
}

export const DASHBOARD_PATH = PATH
