import { open } from '@tauri-apps/plugin-dialog'
import qr from '../../../../../zh-cn/assets/gbtgame-qr.png'
import xbox from '../../../input/xbox.png'
import dualshock4 from '../../../input/dualshock4.png'
import dualsense from '../../../input/dualsense.png'
import switchPro from '../../../input/switch_pro.png'
import layout from '../../../input/pad-layout.tsv?raw'

export type Call = <T>(action: string, arg?: string) => Promise<T>
type Request = <T>(op: string, params?: Record<string, unknown>) => Promise<T>
type Row = { id: string; label: string; value: string }
type ToolResult = { message: string; mode?: string; actions?: string[] }
type CoopState = { external: boolean; enabled: boolean; mode: string | null; tag: string }
type ExtraTrainerInfo = { message: string; enabled: boolean; installed: boolean; canToggle: boolean }
const art: Record<string,string> = { xbox, dualshock4, dualsense, switch_pro: switchPro }

function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', label = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = label
  return node
}
function button(label: string, action: () => void, primary = false) {
  const node = element('button',primary ? 'btn sm primary' : 'btn sm',label)
  node.type = 'button'
  node.onclick = action
  return node
}
function field(value = '') {
  const input = element('input','gbt-field')
  input.value = value
  return input
}
function select(items: [string,string][], value?: string) {
  const node = element('select','select-native')
  items.forEach(([id,text])=>node.add(new Option(text,id)))
  if (value !== undefined) node.value = value
  return node
}
function row(label: string, control: HTMLElement) {
  const wrap = element('label','setting-row')
  wrap.append(element('span','setting-label',label),control)
  return wrap
}
class Sheet {
  dialog = element('dialog','gbt-sheet')
  body = element('div','gbt-sheet-body')
  foot = element('div','gbt-sheet-foot')
  status = element('p','setting-desc gbt-feedback')
  busy = false
  dirty = false
  constructor(title: string, subtitle = '') {
    const head = element('div','section-head')
    head.append(element('h2','section-title',title),button('关闭',()=>this.dismiss()))
    this.dialog.append(head)
    if(subtitle) this.dialog.append(element('p','setting-desc',subtitle))
    this.dialog.append(this.body,this.status,this.foot)
    this.status.setAttribute('role','status')
    this.dialog.addEventListener('cancel',e=>{ e.preventDefault(); this.dismiss() })
    this.dialog.addEventListener('close',()=>this.dialog.remove(),{once:true})
    document.body.append(this.dialog)
    this.dialog.showModal()
  }
  dismiss() {
    if(this.busy) return
    if(!this.dirty) { this.dialog.close(); return }
    this.status.textContent = '有尚未保存的按键修改。'
    if(!this.status.querySelector('button')) this.status.append(button('放弃并关闭',()=>this.dialog.close()))
  }
  async run(work: () => Promise<void>, label = '正在处理…') {
    if(this.busy) return
    this.busy = true
    this.body.inert = this.foot.inert = true
    this.status.textContent = label
    try { await work(); if(this.status.textContent === label) this.status.textContent = '' }
    catch(error) { this.status.textContent = String(error) }
    finally { this.body.inert = this.foot.inert = false; this.busy = false }
  }
  closed(): Promise<void> {
    return new Promise(resolve=>this.dialog.addEventListener('close',()=>resolve(),{once:true}))
  }
}
export function trackProgress(message: string): boolean {
  const status = document.querySelector<HTMLElement>('dialog.gbt-sheet[open]:last-of-type .gbt-feedback')
  if(status) status.textContent = message
  return !!status
}
export async function choosePreviousVodka(versions: {tag:string; title:string; notes?:string}[], current: string): Promise<string | undefined> {
  const sheet = new Sheet('VODKA 旧版本', '当前安装 ' + current + '。切换后继续使用已选择的存档和着色器缓存。')
  let selected: string | undefined
  if (versions.length === 0) {
    sheet.body.append(element('p', 'setting-desc', '没有可安装的更早正式版。'))
  } else {
    const options = select(versions.map(version => [version.tag, version.tag]))
    const notes = element('p','setting-desc')
    const updateNotes = () => {
      const version = versions.find(item => item.tag === options.value)!
      notes.textContent = version.notes?.trim() || version.title
    }
    options.onchange = updateNotes
    updateNotes()
    sheet.body.append(row('选择正式版本', options), notes)
    sheet.foot.append(button('安装所选版本', () => { selected = options.value; sheet.dialog.close() }, true))
  }
  sheet.foot.append(button('取消', () => sheet.dialog.close()))
  await sheet.closed()
  return selected
}

export async function decide(title: string, description: string, accept: string, decline: string) {
  const sheet = new Sheet(title)
  sheet.body.append(element('p','setting-desc',description))
  let answer: boolean | undefined
  sheet.foot.append(button(decline,()=>{ answer=false;sheet.dialog.close() }),button(accept,()=>{ answer=true;sheet.dialog.close() },true))
  await sheet.closed()
  return answer
}
export async function sharedSave(call: Call, previous: string | null) {
  const list = await call<{path:string;label:string}[]>('sources')
  const sheet = new Sheet('共用存档目录','所有线路从这里读取并保存进度。切换目录后，原目录里的文件会保留。')
  const input = field(previous || '')
  const candidates = element('div','gbt-save-list')
  for(const source of list) {
    const choice = button(source.label,()=>{input.value=source.path; input.dispatchEvent(new Event('input'))})
    choice.classList.add('gbt-source')
    choice.append(element('small','setting-desc',source.path))
    choice.dataset.path = source.path
    candidates.append(choice)
  }
  const sync=()=>candidates.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.path===input.value)))
  input.oninput=sync;sync()
  const browse=button('浏览…',()=>void sheet.run(async()=>{
    const selected=await open({title:'选择共用存档目录',directory:true,defaultPath:input.value || undefined})
    if(typeof selected==='string') {input.value=selected;sync()}
  },''))
  input.placeholder='输入完整文件夹路径'
  sheet.body.append(candidates,row('手动路径',input),browse)
  let result: string | undefined
  sheet.foot.append(button('取消',()=>sheet.dialog.close()),button('使用此目录',()=>void sheet.run(async()=>{
    const checked=await call<{path:string;exists:boolean}>('check-save',input.value)
    if(!checked.exists && !await decide('创建存档目录',checked.path,'创建并使用','返回')) return
    result=await call<string>('set-save',checked.path)
    sheet.dialog.close()
  }),true))
  await sheet.closed()
  return result
}
export function workRequest(call: Call, track: string): Request {
  return (op,params={})=>call('workspace',JSON.stringify({op,track,...params}))
}
export async function openTool(name:string,call:Call,track:string,title:string,root:string|null,keyToken:(e:KeyboardEvent)=>string|null, bindings:string, appVersion:string) {
  const request=workRequest(call,track)
  if(name==='docs') { await request('docs'); return }
  if(name==='auto-path') { await request('reset-paths'); return }
  if(name==='input') { await inputPanel(request,title,keyToken,bindings);return }
  const titles:Record<string,string> = {menyoo:'Menyoo DX12',trainer:'WorldSmith', 'trainer-hotfix':'车辆及模型列表修复',kerosene:'Kerosene',vise:'VISE',modmee:'Modmee Character Editor',gta6master:'GTA6Master-Vodka',vicehook:'ViceHook',leonida:'Leonida Map Tracker',nativequit:'NativeQuit',x3gps:'x3GPS',heap:'NVIDIA 着色器堆',defender:'Defender 缓存白名单',relocate:'重新定位运行时',about:'关于中文启动器',proxy:'线路更新代理'}
  const sheet=new Sheet(name === 'coop' ? 'Menyoo 联机组件' : titles[name] || name,name==='about'||name==='proxy'?'':title)
  const complete = sheet.closed()
  const action=(label:string, op:()=>Promise<void>,primary=false)=>button(label,()=>void sheet.run(op),primary)
  await sheet.run(async()=>{
    if(name==='about') {
      const image=element('img','gbt-qr');image.src=qr;image.alt='GBTGame 资源网盘二维码'
      sheet.body.append(image,element('p','setting-label','汉化与整合 · A-FEI-'),element('p','setting-desc','pan.gbtgame.me'),element('p','setting-desc','VODKA 界面与运行时 · skuza / 社区贡献者\nWorldSmith · worldsmithh\nGPL-3.0 · v' + appVersion))
    } else if(name==='proxy') {
      const value=field(await request<string>('proxy'))
      value.placeholder='https://…/'
      sheet.body.append(element('p','setting-desc','更新会在 GitHub 直连、内置代理和自定义代理之间测速并重试。'),row('自定义代理前缀',value))
      sheet.foot.append(action('保存',async()=>{await request('proxy-save',{value:value.value});sheet.dialog.close()},true))
    } else if(name==='relocate') {
      const value=field(root || '')
      sheet.body.append(row('运行时目录',value),action('浏览…',async()=>{
        const folder=await open({directory:true,title:'选择 '+title+' 的运行时目录',defaultPath:value.value || undefined})
        if(typeof folder==='string') value.value=folder
      }))
      sheet.foot.append(action('使用此目录',async()=>{await request('relocate',{value:value.value});sheet.dialog.close()},true))
    } else if(name==='coop') {
      const modes: [string,string][] = [['both','修改器＋联机'], ['online','仅联机'], ['trainer','仅修改器']]
      const display = (state: CoopState) => {
        sheet.foot.replaceChildren()
        if (state.external) {
          sheet.body.replaceChildren(element('p','setting-desc','此线路已通过外部安装器安装 Menyoo。请用原安装器 Install-Menyoo.cmd 选择 Online 或 Both，然后从本启动器进入游戏。'))
          return
        }
        const mode = modes.find(([id]) => id === state.mode)?.[1] || '模式未知'
        const current = state.tag || state.mode || state.enabled ? [state.enabled ? '已启用' : '已停用', mode, state.tag].filter(Boolean).join(' · ') : '未安装'
        const choice = select(modes, state.mode || 'both')
        sheet.body.replaceChildren(element('p','setting-desc','当前安装：' + current), row('安装模式', choice),
          element('p','setting-desc','联机需要启用最新稳定版的「仅联机」或「修改器＋联机」。安装完成后回到联机页面建房或加入好友。'))
        sheet.foot.append(action('安装或更新并启用', async () => {
          const next = await request<CoopState>('coop-apply', {value: choice.value})
          display(next)
          sheet.status.textContent = '已应用到 ' + title + '。'
        }, true))
      }
      display(await request<CoopState>('coop'))
    } else if(name==='menyoo') {
      const display=(state:ToolResult)=>{
        sheet.body.replaceChildren(element('p','setting-desc',state.message))
        sheet.foot.replaceChildren()
        const labels:Record<string,string>={install:'安装或更新',off:'停用',on:'启用','park-world':'暂停独立 WorldSmith','restore-world':'恢复独立 WorldSmith','garage-sync':'同步车库插件'}
        for(const id of [...(state.actions||[]),'garage-sync']) {
          sheet.foot.append(action(labels[id] || id,async()=>{
            const next=await request<ToolResult>('menyoo-change',{value:id})
            display(await request<ToolResult>('menyoo'))
            sheet.status.textContent=next.message
          },id==='install'))
        }
      }
      display(await request<ToolResult>('menyoo'))
    } else if(name==='trainer') {
      sheet.body.append(element('p','setting-desc','已安装版本 · '+(await request<string>('trainer-info') || '未安装')+'\n更新会部署到已安装的兼容线路。'))
      sheet.foot.append(action('安装或更新 WorldSmith',async()=>{sheet.status.textContent=await request<string>('trainer-install')},true))
    } else if(['kerosene','vise','modmee','gta6master','vicehook','leonida','nativequit','x3gps'].includes(name)) {
      const info=element('p','setting-desc')
      sheet.body.append(info)
      let state=await request<ExtraTrainerInfo>('extra-trainer-info',{value:name})
      const toggle=button('停用',()=>void sheet.run(async()=>{
        sheet.status.textContent=await request<string>('extra-trainer-toggle',{value:name,key:state.enabled?'off':'on'})
        await refresh()
      }))
      const refresh=async()=>{
        state=await request<ExtraTrainerInfo>('extra-trainer-info',{value:name})
        info.textContent=state.message
        toggle.hidden=!state.canToggle
        toggle.textContent=state.enabled?'停用':'启用'
      }
      await refresh()
      sheet.foot.append(action('安装或更新 '+titles[name],async()=>{
        sheet.status.textContent=await request<string>('extra-trainer-install',{value:name})
        await refresh()
      },true),toggle)
    } else if(name==='trainer-hotfix') {
      const state=await request<ToolResult>('hotfix')
      sheet.body.append(element('p','setting-desc',state.message))
      if(state.mode==='hotfix'||state.mode==='hotfix-undo') sheet.foot.append(action(state.mode==='hotfix'?'安装修复':'撤销修复',async()=>{
        const next=await request<ToolResult>(state.mode==='hotfix'?'hotfix-install':'hotfix-remove')
        sheet.body.replaceChildren(element('p','setting-desc',next.message));sheet.foot.replaceChildren()
      },true))
    } else if(name==='heap'||name==='defender') {
      const heap=name==='heap'
      sheet.body.append(element('p','setting-desc',heap?'调整 NVIDIA 着色器堆大小。更改会在下次游戏启动时生效。':'仅作用于所选运行时的 cache\\pipelines 着色器缓存。'))
      for(const [id,label] of (heap?[['2048','2048 MiB · 12 GB 及以上显存'],['1024','1024 MiB · 8 GB 显存']]:[['add','添加缓存排除项'],['remove','移除缓存排除项']]))
        sheet.foot.append(action(label,async()=>{sheet.status.textContent=(await request<ToolResult>(name,{value:id})).message}))
    }
  })
  await complete
}


async function inputPanel(request: Request, title: string, keyToken: (e:KeyboardEvent)=>string|null, bindings:string) {
  const sheet=new Sheet('键盘与手柄',title)
  const complete=sheet.closed()
  const edits:Record<string,string>={}
  const padEdits:Record<string,string>={}
  const keyInputs=new Map<string,HTMLInputElement>()
  const padInputs=new Map<string,HTMLButtonElement>()
  const keyboard=element('section')
  const controller=element('section')
  const tabs=element('div','gbt-tools')
  const prompts=select([['auto','自动识别'],['keys','键盘'],['xbox','Xbox'],['playstation','PlayStation']])
  let promptStart='auto',device='',guid='',capture='',appendKeys=false,showPad=false
  let keyboardRows:Row[]=[]
  const dirty=()=>{sheet.dirty=Object.keys(edits).length>0 || Object.keys(padEdits).length>0 || prompts.value!==promptStart}
  const record=(token:string)=>{
    const input=keyInputs.get(capture)
    if(!input)return
    const old=input.value.split(',').map(x=>x.trim()).filter(x=>x && x!=='none')
    input.value=edits[capture]=appendKeys?[...new Set([...old,token])].join(', '):token
    sheet.status.textContent='已录入 '+token;capture='';dirty()
  }
  function key(e:KeyboardEvent) {
    if(!sheet.dialog.open || showPad || !capture)return
    e.preventDefault(); e.stopImmediatePropagation()
    record(keyToken(e) || ('0x'+e.keyCode.toString(16).toUpperCase()))
  }
  function mouse(e:MouseEvent) {
    if(!capture || showPad || !sheet.dialog.contains(e.target as Node))return
    e.preventDefault();e.stopImmediatePropagation()
    record(['Mouse1','Mouse3','Mouse2','Mouse4','Mouse5'][e.button] || 'Mouse1')
  }
  const padSettings=element('div')
  const deviceRow=element('div','gbt-tools')
  const deviceSelect=select([])
  let padReady=false
  async function selectDevice(id:string) {
    device=id
    const data=await request<{guid:string;model:string;rows:Row[]}>('pad-info',{device})
    guid=data.guid
    padSettings.replaceChildren()
    padInputs.clear()
    const diagram=element('div','gbt-pad-diagram')
    const img=element('img');img.src=art[data.model] || xbox;img.alt=data.model
    diagram.append(img)
    const mapPanel=element('div','gbt-bind-list')
    const begin=(item:Row)=>void sheet.run(async()=>{
      const value=await request<string>('pad-capture',{device,key:item.id})
      padEdits[item.id]=value
      padInputs.get(item.id)!.textContent=value
      sheet.status.textContent=item.label+' · '+value;dirty()
    },'松开手柄，再按下要录入的按键或拨动摇杆…')
    for(const item of data.rows) {
      const btn=button(item.value || '录入',()=>begin(item))
      padInputs.set(item.id,btn);mapPanel.append(row(item.label,btn))
    }
    const hh:Record<string,number>={xbox:925,dualsense:879,dualshock4:869,switch_pro:763}
    for(const line of layout.trim().split(/\r?\n/)) {
      const [model,id,label,x,y,w,h]=line.split('\t')
      const item=data.rows.find(r=>r.id===id)
      if(model!==data.model || !item) continue
      const hit=button('',()=>begin(item));hit.title=item.label;hit.setAttribute('aria-label',label)
      hit.className='gbt-pad-hit'
      Object.assign(hit.style,{left:Number(x)/11+'%',width:Number(w)/11+'%',top:Number(y)*100/hh[model]+'%',height:Number(h)*100/hh[model]+'%'})
      diagram.append(hit)
    }
    padSettings.append(diagram,mapPanel)
  }
  const savePad=async()=>{
    if(!Object.keys(padEdits).length)return
    await request('pad-save',{device,value:guid,changes:padEdits})
    for(const k of Object.keys(padEdits))delete padEdits[k]
    dirty()
  }
  async function scan() {
    await savePad()
    const found=await request<{id:string;name:string}[]>('pad-list')
    deviceSelect.replaceChildren(...found.map(d=>new Option(d.name,d.id)))
    padReady=true
    if(found.length) await selectDevice(found.some(d=>d.id===device)?device:found[0].id)
    else { device='';padSettings.replaceChildren(element('p','setting-desc','尚未检测到手柄。连接后点击刷新。')) }
    deviceSelect.value=device
  }
  deviceSelect.onchange=()=>void sheet.run(async()=>{
    const next=deviceSelect.value
    try { await savePad();await selectDevice(next) } catch(e) { deviceSelect.value=device;throw e }
  })
  const show=(pad:boolean)=>{
    capture='';showPad=pad
    controller.hidden=!pad;keyboard.hidden=pad
    keyTab.setAttribute('aria-pressed',String(!pad));padTab.setAttribute('aria-pressed',String(pad))
    if(pad&&!padReady)void sheet.run(scan)
  }
  const keyTab=button('键盘与鼠标',()=>show(false))
  const padTab=button('手柄映射',()=>show(true))
  tabs.append(keyTab,padTab)
  await sheet.run(async()=>{
    const data=await request<{rows:Row[];file:string;prompt:string}>('input',{bindings})
    keyboardRows=data.rows
    prompts.value=promptStart=data.prompt
    prompts.onchange=dirty
    sheet.body.append(row('游戏内提示',prompts),tabs,keyboard,controller)
    const alternate=element('input');alternate.type='checkbox';alternate.onchange=()=>appendKeys=alternate.checked
    keyboard.append(row('录入时追加备用键',alternate),element('p','setting-desc',data.file))
    const board=element('div','gbt-keyboard')
    const lookup=element('div','gbt-tools')
    for(const keys of ['Esc F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12','1 2 3 4 5 6 7 8 9 0 Backspace','Tab Q W E R T Y U I O P','CapsLock A S D F G H J K L Enter','Shift Z X C V B N M','Ctrl Alt Space Left Up Down Right Mouse1 Mouse2 Mouse3 Mouse4 Mouse5']) {
      const line=element('div','gbt-key-line')
      for(const token of keys.split(' ')) line.append(button(token,()=>{
        const matches=keyboardRows.filter(r=>keyInputs.get(r.id)?.value.split(',').some(x=>x.trim().toLowerCase()===token.toLowerCase()))
        lookup.replaceChildren(...matches.map(item=>button(item.label,()=>{keyInputs.get(item.id)?.scrollIntoView({block:'nearest'});capture=item.id;sheet.status.textContent='请为「'+item.label+'」按下新键。'})))
        if(!matches.length) lookup.textContent=token+' 尚未绑定操作'
      }))
      board.append(line)
    }
    keyboard.append(board,lookup)
    for(const item of data.rows) {
      const val=field(item.value);val.setAttribute('aria-label',item.label);keyInputs.set(item.id,val)
      val.oninput=()=>{edits[item.id]=val.value || 'none';dirty()}
      const group=element('div','gbt-tools')
      group.append(val,button('录入',()=>{capture=item.id;sheet.status.textContent='请为「'+item.label+'」按下键盘或鼠标按键。'}))
      keyboard.append(row(item.label,group))
    }
    deviceRow.append(deviceSelect,button('刷新手柄',()=>void sheet.run(scan)))
    controller.append(deviceRow,padSettings)
    document.addEventListener('keydown',key,true)
    document.addEventListener('mousedown',mouse,true)
    sheet.foot.append(button('保存设置',()=>void sheet.run(async()=>{
      await savePad()
      await request('input-save',{value:prompts.value,changes:edits,bindings})
      sheet.dirty=false;sheet.dialog.close()
    }),true))
    show(false)
  })
  await complete
  document.removeEventListener('keydown',key,true)
  document.removeEventListener('mousedown',mouse,true)
}
