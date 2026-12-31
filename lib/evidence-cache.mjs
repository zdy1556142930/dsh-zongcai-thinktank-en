/**
 * Mission-local evidence and search reuse cache.
 *
 * Matching is deliberately lightweight and deterministic: normalized tokens,
 * CJK bigrams and a small TF cosine-style score. It is not a neural embedding
 * and never claims semantic understanding; it avoids repeating already-read
 * URLs/quotes across nodes and attempts.
 */

const MAX_ENTRIES = 600

export function createEvidenceCache() {
  return { schema_version: 1, entries: [], updated_at: null }
}

function cleanText(value, max = 4000) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

function tokenize(text) {
  const s = String(text ?? '').normalize('NFKC').toLowerCase()
  const tokens = []
  for (const word of s.match(/[a-z0-9][a-z0-9_.-]{1,}/g) ?? []) tokens.push(word)
  const cjk = s.match(/[\u3400-\u9fff]+/g) ?? []
  for (const run of cjk) {
    if (run.length === 1) tokens.push(run)
    for (let i = 0; i < run.length - 1; i++) tokens.push(run.slice(i, i + 2))
  }
  return tokens
}

function vector(text) {
  const counts = new Map()
  for (const t of tokenize(text)) counts.set(t, (counts.get(t) ?? 0) + 1)
  return counts
}

export function evidenceSimilarity(query, text) {
  const a = vector(query), b = vector(text)
  if (!a.size || !b.size) return 0
  let dot = 0, na = 0, nb = 0
  for (const v of a.values()) na += v * v
  for (const v of b.values()) nb += v * v
  for (const [k, v] of a) if (b.has(k)) dot += v * (b.get(k) ?? 0)
  return dot / Math.sqrt(na * nb)
}

function normalizeUrl(raw) {
  try {
    const u = new URL(String(raw))
    u.hash = ''
    for (const key of [...u.searchParams.keys()]) if (/^utm_|^spm$|^from$/.test(key)) u.searchParams.delete(key)
    return u.toString()
  } catch { return cleanText(raw, 1000) }
}

function evidenceKey(ev) {
  if (ev?.url) return `url:${normalizeUrl(ev.url)}::${cleanText(ev.claim ?? ev.quote, 160).toLowerCase()}`
  return `text:${cleanText(ev?.quote ?? ev?.claim ?? ev, 240).toLowerCase()}`
}

export function addEvidence(cache, nodeId, attempt, result) {
  if (!cache || typeof cache !== 'object') cache = createEvidenceCache()
  if (!Array.isArray(cache.entries)) cache.entries = []
  const at = new Date().toISOString()
  let added = 0
  for (const raw of Array.isArray(result?.evidence) ? result.evidence : []) {
    const ev = typeof raw === 'string' ? { claim: raw } : raw
    if (!ev || typeof ev !== 'object') continue
    const key = evidenceKey(ev)
    if (key === 'text:') continue
    const existing = cache.entries.find(e => e.key === key)
    if (existing) {
      existing.source_nodes = [...new Set([...(existing.source_nodes ?? []), nodeId])]
      existing.attempts = [...new Set([...(existing.attempts ?? []), `${nodeId}#${attempt}`])]
      existing.updated_at = at
      continue
    }
    cache.entries.push({
      key, kind: 'evidence', claim: cleanText(ev.claim, 1000), quote: cleanText(ev.quote, 4000),
      title: cleanText(ev.title, 500), publisher: cleanText(ev.publisher, 300), url: ev.url ? normalizeUrl(ev.url) : '',
      source_type: cleanText(ev.source_type, 80), published_at: cleanText(ev.published_at, 80),
      accessed_at: cleanText(ev.accessed_at, 80), source_nodes: [nodeId], attempts: [`${nodeId}#${attempt}`],
      created_at: at, updated_at: at,
    })
    added++
  }
  for (const item of Array.isArray(result?.search_log) ? result.search_log : []) {
    const log = typeof item === 'string' ? { query: item } : item
    const query = cleanText(log?.query, 500)
    if (!query) continue
    const key = `query:${query.toLowerCase()}`
    if (cache.entries.some(e => e.key === key)) continue
    cache.entries.push({
      key, kind: 'search_query', query, urls: Array.isArray(log.urls) ? log.urls.slice(0, 20).map(normalizeUrl) : [],
      useful: log.useful !== false, source_nodes: [nodeId], attempts: [`${nodeId}#${attempt}`],
      created_at: at, updated_at: at,
    })
    added++
  }
  if (cache.entries.length > MAX_ENTRIES) {
    cache.entries.sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')))
    cache.entries = cache.entries.slice(0, MAX_ENTRIES)
  }
  cache.updated_at = at
  return added
}

function entryText(entry) {
  return entry?.kind === 'search_query'
    ? [entry.query, ...(entry.urls ?? [])].filter(Boolean).join(' ')
    : [entry?.claim, entry?.title, entry?.quote].filter(Boolean).join(' ')
}

function bm25Scores(query, docs) {
  const q = [...new Set(tokenize(query))]
  if (!q.length || !docs.length) return docs.map(() => 0)
  const tokenized = docs.map(d => tokenize(d.text))
  const avgLen = tokenized.reduce((n, t) => n + t.length, 0) / Math.max(1, tokenized.length)
  const df = new Map()
  for (const tokens of tokenized) {
    for (const term of new Set(tokens)) df.set(term, (df.get(term) ?? 0) + 1)
  }
  const N = docs.length
  return tokenized.map(tokens => {
    const tf = new Map()
    for (const term of tokens) tf.set(term, (tf.get(term) ?? 0) + 1)
    let score = 0
    for (const term of q) {
      const f = tf.get(term) ?? 0
      if (!f) continue
      const idf = Math.log(1 + (N - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5))
      score += idf * ((f * 2.5) / (f + 1.5 * (0.25 + 0.75 * (tokens.length / Math.max(1, avgLen)))))
    }
    return score
  })
}

/**
 * Two first-stage retrievers (BM25 and character/word cosine), fused by RRF,
 * then diversified with MMR. There is no neural Cross-Encoder and this module
 * never presents the fused score as a model embedding similarity.
 */
export function searchEvidence(cache, query, { limit = 4, minScore = 0.06 } = {}) {
  const entries = Array.isArray(cache?.entries) ? cache.entries : []
  if (!entries.length || !String(query ?? '').trim()) return []
  const docs = entries.map(entry => ({ entry, text: entryText(entry) }))
  const bm25 = bm25Scores(query, docs)
  const cosine = docs.map(d => evidenceSimilarity(query, d.text))
  const bmRank = docs.map((_, i) => i).filter(i => bm25[i] > 0).sort((a, b) => bm25[b] - bm25[a])
  const cosRank = docs.map((_, i) => i).filter(i => cosine[i] >= minScore).sort((a, b) => cosine[b] - cosine[a])
  const rankBm = new Map(bmRank.map((i, r) => [i, r + 1]))
  const rankCos = new Map(cosRank.map((i, r) => [i, r + 1]))
  const fused = []
  for (let i = 0; i < docs.length; i++) {
    if (!rankBm.has(i) && !rankCos.has(i)) continue
    const rrf = (rankBm.has(i) ? 1 / (60 + rankBm.get(i)) : 0) + (rankCos.has(i) ? 1 / (60 + rankCos.get(i)) : 0)
    fused.push({ ...docs[i], rrf, bm25: bm25[i], cosine: cosine[i] })
  }
  if (!fused.length) return []
  const maxRrf = Math.max(...fused.map(d => d.rrf))
  for (const d of fused) d.relevance = d.rrf / maxRrf
  const selected = []
  while (selected.length < Math.max(1, limit) && fused.length) {
    let bestIndex = 0, bestMmr = -Infinity
    for (let i = 0; i < fused.length; i++) {
      const d = fused[i]
      const redundancy = selected.length ? Math.max(...selected.map(s => evidenceSimilarity(d.text, s.text))) : 0
      const mmr = 0.78 * d.relevance - 0.22 * redundancy
      if (mmr > bestMmr) { bestMmr = mmr; bestIndex = i }
    }
    const [chosen] = fused.splice(bestIndex, 1)
    selected.push(chosen)
    // Keep the final displayed score as a bounded relevance, not the MMR value.
    if (selected.length >= limit) break
  }
  return selected.map(d => ({ entry: d.entry, score: Math.max(0, Math.min(1, d.relevance)), bm25: d.bm25, cosine: d.cosine }))
}

export function formatEvidenceCache(cache, query, limit = 4) {
  const hit = searchEvidence(cache, query, { limit })
  if (!hit.length) return ''
  const lines = ['【任务内证据缓存（先前节点/尝试已读，先复用再检索；引用前仍需核对原文）】']
  for (const { entry, score } of hit) {
    if (entry.kind === 'search_query') {
      lines.push(`- 已用查询：「${entry.query}」${entry.urls?.length ? `；当时打开：${entry.urls.slice(0, 4).join('、')}` : ''}（来自 ${entry.source_nodes?.join('、')}；相似度 ${score.toFixed(2)}）`)
    } else {
      lines.push(`- ${entry.claim || entry.title || '证据'}｜${entry.title || entry.publisher || '来源'}｜${entry.url || '无网址'}｜摘录：${(entry.quote || '').slice(0, 450) || '（未保存摘录）'}（来自 ${entry.source_nodes?.join('、')}；相似度 ${score.toFixed(2)}）`)
    }
  }
  lines.push('- 缓存只是检索线索：若原文不足、时效不明或与当前验收冲突，必须补查，不得把缓存命中当作已核实。')
  return lines.join('\n')
}

export default {
  createEvidenceCache, addEvidence, searchEvidence, evidenceSimilarity,
  formatEvidenceCache,
}
