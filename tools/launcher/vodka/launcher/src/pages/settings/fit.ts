import { type ConfigFit } from '../../budget'
import { getLanguage, t } from '../../i18n'
import { icons } from '../../controls'
import { esc } from '../../ui'
import './vram-fit.css'

const tx = (key: string, ...args: (string | number)[]) => esc(t(key, ...args))

function number(value: number) {
  return value.toLocaleString(getLanguage(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

function reasonText({ key, params }: ConfigFit['reasons'][number]) {
  return tx(key, ...params.map(value => Number.isFinite(Number(value)) ? number(Number(value)) : value))
}

/** What uses VRAM, biggest first. PS5 Pro detail is part of the console choice. */
function contributors(fit: ConfigFit) {
  const pro = fit.segments.find(part => part.id === 'proDetail')?.gb ?? 0
  return fit.segments.filter(part => part.id !== 'proDetail')
    .map(part => part.id === 'console' && pro ? { ...part, gb: part.gb + pro, labelKey: 'PS5 Pro' } : part)
    .sort((a, b) => b.gb - a.gb)
}

export function renderFitBar(fit: ConfigFit, detail: string, open = false): string {
  if (!fit.budget_gb) return ''
  const scale = Math.max(fit.estimated_gb, fit.total_vram_gb, fit.budget_gb)
  const last = fit.observed
  const uncertainty = last ? 0.15 : 0.3
  const [low, high] = [fit.estimated_gb - uncertainty, fit.estimated_gb + uncertainty].map(number)
  const range = tx('About {0}-{1} GB of ~{2} GB', low, high, number(fit.budget_gb))
  const history = last && tx(last.maxPressureLevel <= 1 && last.overTargetSamples * 100 <= last.totalSamples
    ? 'Last run: {0} GB peak of {1} GB (no memory slowdowns)'
    : 'Last run: {0} GB peak of {1} GB (memory pressure seen)',
    number(last.peakUsedMb / 1024), number(fit.budget_gb))
  const reasons = fit.verdict === 'fits'
    ? [['1 level down', '2 levels down'].includes(detail) ? tx('Fits.') : tx('Fits. Full texture detail.')]
    : fit.reasons.map(reasonText)
  const percent = (gb: number) => 100 * gb / scale
  // Keep all contributors visible even if the estimate exceeds physical memory.
  const parts = contributors(fit)
  const spread = Math.min(uncertainty, scale - fit.estimated_gb)
  return `<section class="fit-meter ${fit.verdict}${open ? ' open' : ''}" aria-label="${tx('Approx. VRAM fit')}">
    <button type="button" id="vram-toggle" data-action="toggle-vram" aria-expanded="${open}" aria-controls="vram-uses"
      title="${tx('Show what uses VRAM')}" aria-label="${tx('VRAM')} · ${range}">
      <strong>${tx('VRAM')}</strong>
      <span class="fit-range">${tx('{0} of {1} GB', '\u0000', number(fit.budget_gb)).replace('\u0000', `<b>${low}–${high}</b>`)}</span>
      ${icons.chevron}
    </button>
    <div class="fit-track" aria-hidden="true" style="--limit:${percent(fit.budget_gb)}%">${
      parts.map(part => `<i data-segment="${part.id}" style="width:${percent(part.gb)}%"></i>`).join('')
    }${spread > 0 ? `<i class="fit-spread" style="width:${percent(spread)}%"></i>` : ''}</div>
    <div class="fit-uses" id="vram-uses"${open ? '' : ' hidden'}>
      ${reasons.map(text => `<p class="fit-reason">${text}</p>`).join('')}
      ${parts.map(part => `<button type="button" id="uses-${part.id}" data-use="${part.id}">
        <span>${tx(part.labelKey)}</span> <bdi>${tx('{0} GB', number(part.gb))}</bdi></button>`).join('')}
      ${history ? `<p class="fit-history">${history}</p>` : ''}
    </div>
  </section>`
}
