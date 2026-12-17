import { translateDisplay } from './i18n'

// Some upstream cards and async Rust messages supply finished text instead of a locale key.
// Keep the original so a live language switch also updates existing nodes and tooltips.
type Original = { source: string; shown: string }
const originals = new WeakMap<Node,Map<string,Original>>()
const attrs = ['title','placeholder','aria-label','alt']
const excluded = 'script,style,textarea,#log-console,[contenteditable="true"],[translate="no"]'

function localized(node: Node, key: string, current: string): string {
  const saved = originals.get(node)?.get(key)
  const source = saved?.shown === current ? saved.source : current
  const raw = source.trim()
  const next = raw && /[a-z]/i.test(raw) ? source.replace(raw, () => translateDisplay(raw)) : source
  if (next !== source) {
    let map = originals.get(node)
    if (!map) { map = new Map(); originals.set(node,map) }
    map.set(key,{source,shown:next})
  } else if (saved) originals.get(node)?.delete(key)
  return next
}
function apply(node: Node): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement
    if (!parent || parent.closest(excluded)) return
    const current = node.nodeValue || ''
    const next = localized(node,'',current)
    if (next !== current) {
      if (parent instanceof HTMLOptionElement && !parent.hasAttribute('value')) parent.value = parent.value
      node.nodeValue = next
    }
  } else if (node instanceof Element && !node.closest(excluded)) {
    for (const attr of attrs) {
      const current = node.getAttribute(attr)
      if (!current) continue
      const next = localized(node,attr,current)
      if (next !== current) node.setAttribute(attr,next)
    }
  }
}
function subtree(node: Node) {
  apply(node)
  if (!(node instanceof Element) || node.closest(excluded)) return
  const walker = document.createTreeWalker(node,NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,{
    acceptNode: n=>n instanceof Element && n.matches(excluded) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
  })
  while(walker.nextNode()) apply(walker.currentNode)
}
export function localizeWindow() {
  const observer = new MutationObserver(records=>{
    for(const rec of records) {
      if(rec.type === 'childList') rec.addedNodes.forEach(subtree)
      else apply(rec.target)
    }
  })
  observer.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:attrs})
  new MutationObserver(()=>subtree(document.body)).observe(document.documentElement,{attributes:true,attributeFilter:['lang']})
  subtree(document.body)
}
