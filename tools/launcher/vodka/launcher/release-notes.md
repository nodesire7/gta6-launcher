**GTA6 中文启动器 v2.31.1 · 为新增修改器补上启用 / 停用开关**

### 本次修复

v2.31.0 新增的 5 个修改器管理弹窗只有「安装或更新」，没有像 Menyoo / WorldSmith 那样的开关。v2.31.1 已补上：

- 新增修改器安装后，管理弹窗会显示 **「停用」**；已停用则显示 **「启用」**。线路状态也改为 `已启用 vX` / `已停用 vX`，与已有修改器一致。
- 停用实现：
  - Kerosene：`mods\Kerosene.asi` ↔ `.disabled`
  - VISE：`vise_core.dll` ↔ `.disabled`
  - Modmee：`plugins\modmee.asi` ↔ `.disabled`
  - GTA6Master：`gta6master.exe` ↔ `.disabled`（停用后开始游戏不再自动启动）
  - ViceHook：`mods\ViceHook.dll` ↔ `.disabled`
- 点击「安装或更新」会清掉旧的 `.disabled`，恢复为启用状态。
- 依赖保护：Kerosene 正在使用时不能直接停用 ViceHook；Modmee 或 Kerosene 正在使用时不能直接停用 VISE（会提示先停用它们），避免把依赖加载器一起拔掉却仍显示启用。
- 若游戏/加载器正在占用文件，停用会给出中文提示而不是静默失败。重新检查会即时显示开关后的状态。
- 其余 v2.31.0 内容不变：Kerosene、VISE、Modmee Character Editor、GTA6Master-Vodka、ViceHook 已接入；不支持的线路不显示；Menyoo/WorldSmith 已有修改器不重复添加；本机 VODKA 的 Kerosene 和安装前备份保持原样。
