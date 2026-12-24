**GTA6 中文启动器 v2.30.6 · 修复 VODKA v0.9.2 PC Setup 着色器清单 / 更新后旧检查结果**

### 问题

PC Setup 的「替换着色器」警告对 v0.9.2 仍拿 v0.9.0 的 183 文件清单去检查，出现“缺少 19 个文件”的旧提示（列出的 `2dc364...compute.tuavs` 等实际在 v0.9.2 官方包中）。而且 VODKA 更新完成后没有重新运行 PC Setup 检查，旧结果会继续显示。

### 修复

- 新增官方 v0.9.2 的 `shader-replace` 清单 `release-shaders-0.9.2.txt`（184 个文件，来自官方 vodka-win64.zip；0.9.1 也共用同一清单）。
- `pcsetup.rs` 对 0.9.1 / 0.9.2 使用该清单；v0.9.0 仍用原 183 文件清单，v0.9.2 不再用 0.9.0 清单误报。新增 Rust 回归测试 `v092_pack_has_its_own_184_file_manifest_and_no_v090_omissions`。
- VODKA 更新成功、回退成功后调用 `refreshSetup()`，PC Setup 立即用新版本重新检查，不保留更新前的旧警告。
- 本机 v0.9.2 的 `shader-replace` 经核对 184/184 与官方 zip 一致，0 缺失。

版本 2.30.6。
