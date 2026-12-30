import type { DiagnosticLogLine } from '../api/diagnostics'
import { t } from '../i18n'

// apps/larp/src/mods.rs emits both a trace and a stderr message for each
// file. The trace writer is asynchronous, so either can arrive first.
export class ModLoadSummary {
  private loaded = new Set<string>()
  private failed = new Set<string>()
  private delegated = new Set<string>()
  private disabled = false

  /** Only a new outcome should restart the settle timer. */
  add(line: DiagnosticLogLine): boolean {
    if (line.category !== 'game' || line.source === 'launcher') return false
    if (!line.text.includes('mod') && !line.text.includes('Mod ')) return false
    const text = line.text.trim().replace(/^(?:\d\S*Z\s+)?(?:INFO|WARN)\s+(?:vodka|larp)::mods:\s+/, '')
    if (text === 'mods: off (LARP_NO_MODS=1)') {
      if (this.disabled) return false
      this.disabled = true
      return true
    }

    const loaded = /^Mod (.+) loaded \(.+\.(dll|asi)\)\.$/i.exec(text)
      ?? /^mod loaded mod_name=(.+?) path=.+\.(dll|asi)$/i.exec(text)
    if (loaded) return remember(this.loaded, loaded[1] + '.' + loaded[2])

    const plugin = /^Mod (.+): left to vicehook\.dll, which loads the \.asi files beside it\.$/i.exec(text)
      ?? /^mod left to its plugin host mod_name=(.+?) path=.+\.asi host=(?:.*[\\/])?vicehook\.dll$/i.exec(text)
    if (plugin) return remember(this.delegated, plugin[1])

    // Only the failure trace identifies the extension. Upgrade the provisional
    // console entry when it arrives, keeping same-stem DLL and ASI failures.
    const failure = /^mod failed to load mod_name=(.+?) path=.+\.(dll|asi) error=\d+$/i.exec(text)
      ?? /^Mod (.+) did not load \(Windows error \d+\): running without it\.$/.exec(text)
    if (!failure) return false
    const name = fileKey(failure[1])
    const before = this.failed.size
    if (failure[2]) {
      this.failed.delete(name + '?')
      this.failed.add(name + '.' + failure[2].toLowerCase())
    } else if (!this.failed.has(name + '.dll') && !this.failed.has(name + '.asi')) {
      this.failed.add(name + '?')
    }
    return this.failed.size > before
  }

  text(): string {
    if (this.disabled) return t('Mods are off')
    const parts = [t('Mods')]
    if (this.loaded.size) parts.push(t('Active') + ' ' + this.loaded.size)
    if (this.failed.size) parts.push(t('Failed') + ' ' + this.failed.size + ' → ' + t('Logs'))
    // ViceHook is the only ASI host. A handoff does not confirm a load.
    if (this.delegated.size) parts.push(t('Plugins') + ' ' + this.delegated.size + ' → ViceHook')
    return parts.join(' · ')
  }
}

function remember(files: Set<string>, name: string): boolean {
  const before = files.size
  files.add(fileKey(name))
  return files.size > before
}

// Match the loader's ASCII-only case folding.
function fileKey(name: string): string {
  return name.replace(/[A-Z]/g, c => c.toLowerCase())
}
