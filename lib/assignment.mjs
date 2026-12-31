/**
 * Effective role/model for one node without mutating the mission roster.
 * Priority: user's explicit dashboard override, scheduler-assigned cascade
 * route, then the expert's base model.
 */

export function expertForNode(state, node) {
  const base = state?.team?.experts?.find(role => role.id === node?.owner)
  if (!base) return undefined
  if (node?.model_override) return { ...base, model: node.model_override }
  if (node?.cascade_route?.provider && node?.cascade_route?.model) return { ...base, model: node.cascade_route }
  return base
}

export function modelLabel(model) {
  if (!model?.provider || !model?.model) return null
  return `${model.provider} / ${model.model}`
}
