// Optional Claude Code prompt-band mod: displays current session cost (main model vs. sub-agents),
// 5-hour / 7-day plan limits, and 7-day / all-time totals read from usage-summary.json in the usage-report data dir
// (or the v0.1 %USERPROFILE%\claude-usage folder), written by skills/usage-report/scripts/usage-report.mjs. API-equivalent estimates only; subscriptions bill the plan.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

const line = atom({ plugin: 'usage-line', key: 'text' } as const, '')

type Summary = { generatedAt: string; total: number; last7: number; today: number; last7Agents: number }

const money = (n: number) =>
  n >= 1000 ? `$${Math.round(n).toLocaleString('en-US')}` : n >= 100 ? `$${n.toFixed(0)}` : `$${n.toFixed(2)}`

const modelName = (id: string) => {
  const m = id.match(/claude-([a-z]+)-(\d+)(?:-(\d+))?/)
  if (!m) return id
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}`
}

export const register: Register = (on) => {
  const agents = new Map<string, { model: string; usd: number }>()
  let summary: Summary | null = null
  let home = ''

  const readSummary = async ($) => {
    if (!home) home = $.plugin.root.split(/[\\/]\.claude[\\/]/)[0]
    summary = null
    // v0.2 writes to the per-user data dir; v0.1 installs keep ~/claude-usage.
    for (const p of [
      `${home}/AppData/Local/usage-report/usage-summary.json`,
      `${home}/Library/Application Support/usage-report/usage-summary.json`,
      `${home}/.local/share/usage-report/usage-summary.json`,
      `${home}/claude-usage/usage-summary.json`,
    ]) {
      try {
        summary = JSON.parse(await $.fs.read(p)) as Summary
        break
      } catch {
        // try the next location
      }
    }
  }

  const rebuildSummary = async ($) => {
    if (!home) home = $.plugin.root.split(/[\\/]\.claude[\\/]/)[0]
    try {
      await $.process.run(['node', `${home}/claude-usage/usage-report.mjs`], { timeoutMs: 180_000 })
    } catch {
      // No process access on this host: keep reading the last generated summary file.
    }
    await readSummary($)
  }

  const refresh = async ($) => {
    try {
      await refreshInner($)
    } catch (err) {
      await update($, line, () => `usage line error: ${String(err).slice(0, 120)}`)
    }
  }

  const refreshInner = async ($) => {
    const u = await $.session.usage()
    const session = u.cost?.usd ?? 0
    try {
      for (const a of await $.agent.list()) {
        if (a.cost) agents.set(a.id, { model: a.model ?? 'other', usd: a.cost.usd })
      }
    } catch {
      // Sub-agent list unavailable on this surface.
    }
    const perModel = new Map<string, number>()
    let agentUsd = 0
    for (const a of agents.values()) {
      agentUsd += a.usd
      perModel.set(a.model, (perModel.get(a.model) ?? 0) + a.usd)
    }
    const parts: string[] = []
    const split = [...perModel.entries()]
      .sort((x, y) => y[1] - x[1])
      .map(([m, usd]) => `${modelName(m)} ${money(usd)}`)
    parts.push(
      `Session ${money(session)} (main ${money(Math.max(0, session - agentUsd))} · sub-agents ${money(agentUsd)}${
        split.length ? ': ' + split.join(', ') : ''
      })`
    )
    const five = (u.rateLimits ?? []).find((r) => r.kind === 'five_hour')
    const seven = (u.rateLimits ?? []).find((r) => r.kind === 'seven_day')
    if (five || seven) {
      parts.push(`limits ${five ? `5h ${five.percentUsed}%` : ''}${five && seven ? ' · ' : ''}${seven ? `7d ${seven.percentUsed}%` : ''}`)
    }
    if (summary) parts.push(`7 days ${money(summary.last7)} · all ${money(summary.total)}`)
    await update($, line, () => parts.join('  |  '))
  }

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await readSummary($)
    await refresh($)
    $.clock.every(60_000, () => void refresh($))
    $.clock.every(15 * 60_000, () => void rebuildSummary($).then(() => refresh($)))
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const text = await read($, line)
    if (e.props.hasSurvey) return next(e)
    if (!text) void refresh($)
    const { Text } = $.ui.resolve(e)
    return <Text dimColor>{text || 'usage: loading…'}</Text>
  })
}
