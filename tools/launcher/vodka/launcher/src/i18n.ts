import { extraLocales, zhCNExtra } from './locales/extra'
import { launcherZh } from './locales/zh-CN-launcher'
import { zhCN } from './locales/zh-CN'
import { zhCNV081 } from './locales/zh-CN-v081'
import type { Language } from './types'

export const LAUNCHER_LANGUAGES: readonly [Language, string][] = [
  ['en', 'English'],
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['es', 'Español'],
  ['pt-BR', 'Português (Brasil)'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['ru', 'Русский'],
  ['it', 'Italiano'],
  ['pl', 'Polski'],
  ['tr', 'Türkçe'],
  ['ko', '한국어'],
]

const SUPPORTED = new Set<string>(LAUNCHER_LANGUAGES.map(([code]) => code))
// v0.8.1 adds a large set of settings/preset strings. Keep the existing
// launcher's own translations (including custom Chinese integrations) first,
// then fill any missing key from the upstream v0.8.1 Chinese dictionary.
const ZH_CN_MERGED: Record<string, string> = { ...zhCNV081, ...zhCN, ...zhCNExtra, ...launcherZh }

let language: Language = 'en'

export function setLanguage(value: unknown): Language {
  language = typeof value === 'string' && SUPPORTED.has(value) ? (value as Language) : 'en'
  document.documentElement.lang = language
  return language
}

export function getLanguage(): Language {
  return language
}

function lookup(source: string): string {
  if (language === 'en') return source
  if (language === 'zh-CN') {
    return Object.hasOwn(ZH_CN_MERGED, source) ? ZH_CN_MERGED[source] : source
  }
  const table = extraLocales[language]
  return table && Object.hasOwn(table, source) ? table[source] : source
}

/** Translates `source` into the active launcher language, falling back to English. */
export function t(source: string, ...args: (string | number)[]): string {
  const text = lookup(source)
  return args.length ? text.replace(/\{(\d+)\}/g, (key, index) => String(args[Number(index)] ?? key)) : text
}

// Reuse the same numbered templates when the backend has already formatted its arguments.
const patterns = Object.keys(ZH_CN_MERGED).filter(key=>/\{\d+\}/.test(key))
  .sort((a,b)=>b.replace(/\{\d+\}/g,'').length - a.replace(/\{\d+\}/g,'').length)
  .map(key=>{
    const order: number[] = []
    const parts = key.split(/(\{\d+\})/).map((part,index,all)=>{
      if (/^\{\d+\}$/.test(part)) { order.push(Number(part.slice(1,-1))); return /^ GB\b/.test(all[index+1] || '') ? '([0-9.,]+)' : '(.*?)' }
      return part.replace(/[.*+?^$()|[\]\\{}]/g,'\\$&')
    })
    return {key,order,match:new RegExp('^'+parts.join('')+'$','u')}
  })

export function translateDisplay(source: string, depth = 0): string {
  if (language !== 'zh-CN') return lookup(source)
  const exact = lookup(source)
  if (exact !== source || depth >= 3 || source.length>1800 || /^(?:[A-Z]:[\\/]|\\\\|https?:\/\/)/i.test(source)) return exact
  for(const pattern of patterns) {
    const found=pattern.match.exec(source)
    if(!found) continue
    const args:string[]=[]
    pattern.order.forEach((n,i)=>{args[n]=translateDisplay(found[i+1],depth+1)})
    return t(pattern.key,...args)
  }
  return source
}
