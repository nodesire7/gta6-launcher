import { invoke } from '@tauri-apps/api/core'
import { networkRequest, type NetworkMode, type NetworkSettings } from './gbt-model'

const descriptions: Record<NetworkMode, string> = {
  system: '仅按 Windows 代理规则连接。未设置代理的站点直接连接。',
  fastgithub: '内置 FastGithub 仅加速 GitHub 及其下载域名，无需安装其他软件，也不使用第三方镜像。其他站点沿用系统代理。',
  auto: '优先使用系统代理。若 GitHub 未走系统代理，自动启用内置 FastGithub，并对 GitHub 下载镜像测速择优。',
  direct: '直接连接各站点，跳过代理、内置加速和下载镜像。',
  custom: '所有站点共用下方的代理，跳过内置加速和下载镜像。',
}

export async function openNetwork(): Promise<boolean> {
  let saved: NetworkSettings = { mode: 'system', url: '', hasCredentials: false }
  let unreadable = false
  try {
    const settings = await invoke<NetworkSettings>('gbt_network', { operation: 'get' })
    if (!settings || !Object.hasOwn(descriptions, settings.mode)) throw new Error('未知的代理模式')
    saved = settings
  } catch {
    // Permit an explicit overwrite after a profile move or damaged credential file.
    // The displayed fallback is never persisted or used for network traffic on open.
    unreadable = true
  }
  const dialog = document.createElement('dialog')
  dialog.id = 'gbt-network'
  dialog.className = 'save-confirm gbt-dialog'
  dialog.setAttribute('aria-labelledby', 'gbt-network-title')
  dialog.innerHTML = `
    <h2 id="gbt-network-title">线路统一代理</h2>
    <p>中文启动器和所有线路的更新检查、更新包下载，以及组件、修改器和其他扩展的下载共用此设置。保存后立即对新请求生效。</p>
    ${unreadable ? '<p role="alert" class="gbt-error">无法读取已保存的代理配置。请重新选择连接方式并保存以覆盖旧设置。取消将保留原文件。</p>' : ''}
    <fieldset>
      <label for="gbt-mode">连接方式</label>
      <select id="gbt-mode" class="gbt-control" aria-describedby="gbt-mode-note">
        <option value="system">系统代理（默认）</option>
        <option value="fastgithub">FastGithub（内置）</option>
        <option value="auto">自动选择</option>
        <option value="direct">直接连接</option>
        <option value="custom">自定义 HTTP / SOCKS</option>
      </select>
      <p id="gbt-mode-note" aria-live="polite"></p>
      <div id="gbt-custom">
        <label for="gbt-url">代理地址</label>
        <div class="gbt-inline">
          <input class="gbt-control" id="gbt-url" autocomplete="off" spellcheck="false"
            type="password" placeholder="socks5://127.0.0.1:1080" dir="ltr" aria-describedby="gbt-auth gbt-protocols">
          <button type="button" class="btn sm" data-network="show" aria-pressed="false">显示</button>
        </div>
        <p id="gbt-auth"></p>
        <p id="gbt-protocols">支持 HTTP、SOCKS、SOCKS4、SOCKS4A、SOCKS5 和 SOCKS5H。用 SOCKS5H 让代理解析域名。</p>
        <p>例如 <code>http://127.0.0.1:7890</code>。可在地址中加入 <code>用户名:密码@</code>。</p>
      </div>
      <div class="version-actions">
        <button class="btn sm" data-network="cancel">取消</button>
        <button class="btn sm" data-network="test">测试连接</button>
        <button class="btn sm primary" data-network="save">保存</button>
      </div>
    </fieldset>
    <p role="status" aria-live="polite">测试连接不会更改已保存的设置。</p>`
  const fields = dialog.querySelector('fieldset')!
  const mode = dialog.querySelector<HTMLSelectElement>('#gbt-mode')!
  const input = dialog.querySelector<HTMLInputElement>('#gbt-url')!
  const show = dialog.querySelector<HTMLButtonElement>('[data-network="show"]')!
  const status = dialog.querySelector<HTMLElement>('[role=status]')!
  const auth = dialog.querySelector<HTMLElement>('#gbt-auth')!
  mode.value = saved.mode
  input.value = saved.url || ''
  const reveal = (visible: boolean) => {
    input.type = visible ? 'text' : 'password'
    show.textContent = visible ? '隐藏' : '显示'
    show.setAttribute('aria-pressed', String(visible))
  }
  function sync(): void {
    dialog.querySelector<HTMLElement>('#gbt-custom')!.hidden = mode.value !== 'custom'
    dialog.querySelector<HTMLElement>('#gbt-mode-note')!.textContent = descriptions[mode.value as NetworkMode]
    auth.hidden = !saved.hasCredentials
    auth.textContent = saved.url === input.value.trim() ? '已保存认证信息。保留此地址可继续使用。' : '地址已更改，请按需重新填写认证信息。'
    status.textContent = '测试连接不会更改已保存的设置。'
    status.classList.remove('gbt-error')
  }
  mode.onchange = () => { reveal(false); sync() }
  input.oninput = sync
  show.onclick = () => reveal(input.type === 'password')
  dialog.querySelector<HTMLButtonElement>('[data-network="cancel"]')!.onclick = () => dialog.close()
  dialog.oncancel = event => { if (fields.disabled) event.preventDefault() }
  for (const operation of ['test', 'save']) {
    dialog.querySelector<HTMLButtonElement>(`[data-network="${operation}"]`)!.onclick = async () => {
      fields.disabled = true
      reveal(false)
      status.classList.remove('gbt-error')
      status.textContent = operation === 'test' ? '正在测试连接…' : '正在保存…'
      try {
        const config = networkRequest(saved, mode.value as NetworkMode, input.value)
        if (operation === 'test') {
          status.textContent = await invoke<string>('gbt_network', { operation, config })
        } else {
          await invoke<NetworkSettings>('gbt_network', { operation, config })
          dialog.close('saved')
        }
      } catch (error) {
        status.classList.add('gbt-error')
        // Never echo a URL with credentials, even if a transport adds it to an error.
        status.textContent = String(error).replace(/\S*:\/\/\S+/g, '代理地址')
      } finally {
        fields.disabled = false
      }
    }
  }
  sync()
  document.body.append(dialog)
  return new Promise(resolve => {
    dialog.onclose = () => {
      input.value = ''
      dialog.remove()
      resolve(dialog.returnValue === 'saved')
    }
    dialog.showModal()
  })
}
